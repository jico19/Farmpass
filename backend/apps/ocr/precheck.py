"""Stateless, concurrent OCR pre-validation for permit application documents.

Runs OCR extraction and lenient cross-checking directly against uploaded bytes
before any PermitApplication / TransportOrigin / SubmittedDocument rows are
written to the database.

Design rules:
  - Only confident value mismatches (``conflicts``) trigger rejection.
  - Missing/unreadable fields (``warnings``) or OCR/Gemini outages fail open
    so legitimate farmers are never blocked by poor scans or API downtime.
  - Successful extractions are cached by ``(doc_type, sha256)`` so the actual
    submission right after pre-validation reuses the OCR result without paying
    for a second OCR/Gemini pass.
"""

from __future__ import annotations

import hashlib
import io
import logging
import mimetypes
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import dataclass
from datetime import date
from typing import Iterable

from django.conf import settings
from django.core.cache import cache

from .extractors import (
    extract_cis,
    extract_endorsement_cert,
    extract_handlers_license,
    extract_traders_pass,
    extract_transport_carrier,
)
from .providers import GeminiDocumentParser, OCRProviderError, OCRSpaceProvider
from .validators import evaluate_document_validation

logger = logging.getLogger(__name__)

PRECHECK_CACHE_TTL_SECONDS = 15 * 60  # 15 minutes
PRECHECK_SUPPORTED_TYPES = frozenset(
    {
        'cis',
        'endorsement_cert',
        'handlers_license',
        'transport_carrier_reg',
        'traders_pass',
    }
)

_REGEX_EXTRACTORS = {
    'handlers_license': extract_handlers_license,
    'transport_carrier_reg': extract_transport_carrier,
    'traders_pass': extract_traders_pass,
    'cis': extract_cis,
    'endorsement_cert': extract_endorsement_cert,
}

FIELD_LABELS = {
    'number_of_animals': 'Pig Count',
    'barangay': 'Barangay',
    'proprietor_name': 'Shipper / Farmer Name',
    'hauler_name': 'Hauler Name',
    'raiser_name': 'Source Farmer Name',
    'name_of_applicant': 'Applicant Name',
    'shipment_date': 'Transport Date',
    'destination': 'Destination',
    'date_of_expiration': 'Expiration Date',
}

GENERAL_REJECTION_MESSAGE = (
    'Some details in your application do not match your uploaded documents. '
    'Please review the highlighted items below and try again.'
)


@dataclass(frozen=True)
class ApplicationContext:
    destination: str
    transport_date: date | None
    farmer_name: str


@dataclass(frozen=True)
class OriginContext:
    index: int
    barangay_name: str
    number_of_pigs: int | None
    source_farmer_name: str = ''


@dataclass(frozen=True)
class PrecheckFileItem:
    key: str
    doc_type: str
    filename: str
    file_bytes: bytes
    label: str
    origin_index: int | None = None


def compute_file_sha256(file_bytes: bytes) -> str:
    return hashlib.sha256(file_bytes).hexdigest()


def _cache_key(doc_type: str, sha256: str) -> str:
    return f'ocr_precheck:v1:{doc_type}:{sha256}'


def get_cached_precheck_extraction(doc_type: str, sha256: str) -> dict | None:
    if not doc_type or not sha256:
        return None
    try:
        cached = cache.get(_cache_key(doc_type, sha256))
    except Exception as exc:
        logger.debug('OCR precheck cache read failed: %s', exc)
        return None
    if isinstance(cached, dict) and 'extracted' in cached:
        return deepcopy(cached)
    return None


def cache_precheck_extraction(
    doc_type: str,
    sha256: str,
    extracted: dict,
    provider: str,
) -> None:
    if not doc_type or not sha256 or not isinstance(extracted, dict):
        return
    try:
        cache.set(
            _cache_key(doc_type, sha256),
            {'extracted': deepcopy(extracted), 'provider': provider},
            timeout=PRECHECK_CACHE_TTL_SECONDS,
        )
    except Exception as exc:
        logger.debug('OCR precheck cache write failed: %s', exc)


def _guess_mime_type(filename: str) -> str:
    mime_type, _ = mimetypes.guess_type(filename or 'document.jpg')
    if mime_type:
        return mime_type
    return 'application/pdf' if (filename or '').lower().endswith('.pdf') else 'image/jpeg'


def _extract_tier1_ocrspace(file_bytes: bytes, filename: str, doc_type: str) -> tuple[dict, str]:
    provider = OCRSpaceProvider()
    text = provider.extract_text(file_obj=io.BytesIO(file_bytes), filename=filename)
    extractor = _REGEX_EXTRACTORS[doc_type]
    return extractor(text), 'ocrspace'


def _extract_tier2_gemini(file_bytes: bytes, filename: str, doc_type: str) -> tuple[dict, str]:
    parser = GeminiDocumentParser()
    mime_type = _guess_mime_type(filename)
    extracted = parser.extract_fields(
        file_bytes=file_bytes,
        mime_type=mime_type,
        doc_type=doc_type,
    )
    return extracted, 'gemini'


def run_document_precheck(
    item: PrecheckFileItem,
    app_ctx: ApplicationContext,
    origin_ctx: OriginContext | None,
    known_barangays: Iterable[str] | None = None,
) -> dict:
    """Extract and validate one document in memory without touching application DB tables."""
    if item.doc_type not in PRECHECK_SUPPORTED_TYPES:
        return {
            'key': item.key,
            'doc_type': item.doc_type,
            'label': item.label,
            'origin_index': item.origin_index,
            'sha256': '',
            'provider': 'none',
            'extracted': {},
            'conflicts': {},
            'warnings': {},
            'all_errors': {},
            'from_cache': False,
        }

    sha256 = compute_file_sha256(item.file_bytes)
    cached = get_cached_precheck_extraction(item.doc_type, sha256)
    if cached is not None:
        extracted = cached.get('extracted') or {}
        provider_used = cached.get('provider') or 'ocrspace'
        eval_result = evaluate_document_validation(
            item.doc_type,
            extracted,
            origin=origin_ctx,
            application=app_ctx,
            known_barangays=known_barangays,
        )
        return {
            'key': item.key,
            'doc_type': item.doc_type,
            'label': item.label,
            'origin_index': item.origin_index,
            'sha256': sha256,
            'provider': provider_used,
            'extracted': extracted,
            'conflicts': eval_result['conflicts'],
            'warnings': eval_result['warnings'],
            'all_errors': eval_result['all_errors'],
            'from_cache': True,
        }

    extracted: dict = {}
    provider_used = 'none'
    tier1_failed = False
    eval_result = {'conflicts': {}, 'warnings': {}, 'all_errors': {}}

    # Tier 1: OCR.space + regex
    try:
        extracted, provider_used = _extract_tier1_ocrspace(
            item.file_bytes, item.filename, item.doc_type
        )
        eval_result = evaluate_document_validation(
            item.doc_type,
            extracted,
            origin=origin_ctx,
            application=app_ctx,
            known_barangays=known_barangays,
        )
    except (OCRProviderError, Exception) as exc:
        logger.warning('Precheck Tier 1 OCR failed for %s (%s): %s', item.key, item.doc_type, exc)
        tier1_failed = True

    # Tier 2: Gemini Vision rescue if Tier 1 failed OR produced any conflict/warning
    if tier1_failed or eval_result['all_errors']:
        if item.doc_type in GeminiDocumentParser.SCHEMAS:
            try:
                gemini_extracted, gemini_provider = _extract_tier2_gemini(
                    item.file_bytes, item.filename, item.doc_type
                )
                extracted = gemini_extracted
                provider_used = gemini_provider
                eval_result = evaluate_document_validation(
                    item.doc_type,
                    extracted,
                    origin=origin_ctx,
                    application=app_ctx,
                    known_barangays=known_barangays,
                )
            except (OCRProviderError, Exception) as exc:
                logger.warning(
                    'Precheck Tier 2 Gemini rescue failed for %s (%s): %s',
                    item.key,
                    item.doc_type,
                    exc,
                )
                if tier1_failed:
                    # Both providers failed -> fail open (no conflicts)
                    return {
                        'key': item.key,
                        'doc_type': item.doc_type,
                        'label': item.label,
                        'origin_index': item.origin_index,
                        'sha256': sha256,
                        'provider': 'none',
                        'extracted': {},
                        'conflicts': {},
                        'warnings': {'ocr_unavailable': str(exc)},
                        'all_errors': {'ocr_unavailable': str(exc)},
                        'from_cache': False,
                    }

    if provider_used != 'none' and isinstance(extracted, dict) and any(
        v is not None and v != '' for v in extracted.values()
    ):
        cache_precheck_extraction(item.doc_type, sha256, extracted, provider_used)

    return {
        'key': item.key,
        'doc_type': item.doc_type,
        'label': item.label,
        'origin_index': item.origin_index,
        'sha256': sha256,
        'provider': provider_used,
        'extracted': extracted,
        'conflicts': eval_result['conflicts'],
        'warnings': eval_result['warnings'],
        'all_errors': eval_result['all_errors'],
        'from_cache': False,
    }


def _build_issue_entry(result: dict) -> dict | None:
    conflicts = result.get('conflicts') or {}
    if not conflicts:
        return None
    fields = []
    for field_key in conflicts.keys():
        label = FIELD_LABELS.get(field_key, field_key.replace('_', ' ').title())
        if label not in fields:
            fields.append(label)
    return {
        'document_type': result['doc_type'],
        'document_label': result['label'],
        'origin_index': result['origin_index'],
        'fields': fields,
        'details': list(conflicts.values()),
    }


def precheck_application_documents(
    items: list[PrecheckFileItem],
    app_ctx: ApplicationContext,
    origins_by_index: dict[int, OriginContext],
    known_barangays: Iterable[str] | None = None,
) -> dict:
    """Concurrently pre-check all uploaded documents for an application.

    Returns:
        {
            'valid': bool,
            'message': str | None,
            'issues': list[dict],
            'results': list[dict],
        }
    """
    if not getattr(settings, 'OCR_PRECHECK_ENABLED', True) or not items:
        return {'valid': True, 'message': None, 'issues': [], 'results': []}

    known_list = list(known_barangays) if known_barangays is not None else None

    def _run_one(item: PrecheckFileItem) -> dict:
        origin_ctx = (
            origins_by_index.get(item.origin_index)
            if item.origin_index is not None
            else None
        )
        return run_document_precheck(
            item,
            app_ctx=app_ctx,
            origin_ctx=origin_ctx,
            known_barangays=known_list,
        )

    if len(items) == 1:
        results = [_run_one(items[0])]
    else:
        max_workers = min(4, len(items))
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            results = list(executor.map(_run_one, items))

    issues = []
    for res in results:
        entry = _build_issue_entry(res)
        if entry:
            issues.append(entry)

    return {
        'valid': len(issues) == 0,
        'message': GENERAL_REJECTION_MESSAGE if issues else None,
        'issues': issues,
        'results': results,
    }
