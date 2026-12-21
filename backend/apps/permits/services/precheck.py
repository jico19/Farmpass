"""Permit-level pre-validation orchestrator (DB-free before final submit).

Translates permit application FormData + uploaded files into stateless OCR
pre-check items, runs concurrent OCR cross-checking, and raises a structured
DRF ValidationError (HTTP 400) before any database writes occur.
"""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import FileExtensionValidator
from rest_framework.exceptions import ValidationError

from apps.api.models import validate_file_content
from apps.maps.models import Barangay
from apps.ocr.precheck import (
    FIELD_LABELS,
    GENERAL_REJECTION_MESSAGE,
    ApplicationContext,
    OriginContext,
    PrecheckFileItem,
    precheck_application_documents,
)
from apps.ocr.validators import evaluate_document_validation

from .. import models

_ALLOWED_EXTENSIONS = FileExtensionValidator(allowed_extensions=["pdf", "jpg", "jpeg", "png"])

_DOC_DISPLAY_LABELS = {
    "cis": "CIS",
    "endorsement_cert": "Barangay Endorsement",
    "handlers_license": "Handler's License",
    "transport_carrier_reg": "Vehicle Registration",
    "traders_pass": "Trader's Pass",
}


class PrecheckRejectionError(ValidationError):
    """Structured HTTP 400 raised when uploaded documents conflict with form inputs."""

    default_code = "document_mismatch"

    def __init__(self, result: dict):
        self.precheck_result = result
        super().__init__(
            detail=result.get("message") or GENERAL_REJECTION_MESSAGE,
            code=self.default_code,
        )

    def to_response_payload(self) -> dict:
        return {
            "error": "Document mismatch detected",
            "detail": self.precheck_result.get("message") or GENERAL_REJECTION_MESSAGE,
            "code": self.default_code,
            "issues": self.precheck_result.get("issues") or [],
        }


def _validate_uploaded_file(file_obj) -> None:
    try:
        _ALLOWED_EXTENSIONS(file_obj)
        models.validate_file_size(file_obj)
        validate_file_content(file_obj)
    except DjangoValidationError as exc:
        messages = exc.messages if hasattr(exc, "messages") else [str(exc)]
        raise ValidationError({"file": messages}) from exc
    finally:
        if hasattr(file_obj, "seek"):
            try:
                file_obj.seek(0)
            except Exception:
                pass


def _read_uploaded_bytes(file_obj) -> bytes:
    if hasattr(file_obj, "seek"):
        file_obj.seek(0)
    data = file_obj.read()
    if hasattr(file_obj, "seek"):
        file_obj.seek(0)
    return data


def _compute_origin_pig_total(origin_data: dict) -> int:
    total = sum(int(origin_data.get(field) or 0) for field in models.TransportOrigin.PIG_FIELDS)
    if total == 0:
        total = int(origin_data.get("number_of_pigs") or 0)
    return total


def _format_doc_label(doc_type: str, barangay_name: str | None = None, origin_index: int | None = None) -> str:
    base = _DOC_DISPLAY_LABELS.get(doc_type, doc_type.replace("_", " ").title())
    if barangay_name:
        return f"{base} — Brgy. {barangay_name}"
    if origin_index is not None:
        return f"{base} — Location #{origin_index + 1}"
    return base


def _get_known_barangays() -> list[str]:
    return list(Barangay.objects.values_list("name", flat=True))


def _check_required_new_application_files(validated_data: dict, files, user) -> None:
    origins_data = validated_data.get("origins") or []
    if not origins_data:
        raise ValidationError("Application has no transport origins.")

    user_farmer_docs = (
        {doc.document_type: doc for doc in user.farmer_documents.all()}
        if hasattr(user, "farmer_documents")
        else {}
    )
    for req in ("handlers_license", "transport_carrier_reg"):
        if req not in files:
            if not (req in user_farmer_docs and user_farmer_docs[req].file):
                raise ValidationError(f"Missing required document: {req.replace('_', ' ').title()}")

    destination_upper = (validated_data.get("destination") or "").upper()
    endorsement_required = "SARIAYA" not in destination_upper

    for i in range(len(origins_data)):
        if f"origin_{i}_cis" not in files:
            raise ValidationError(
                f"Missing Certificate of Inspection and Stewardship (CIS) for origin #{i + 1}"
            )
        if endorsement_required and f"origin_{i}_endorsement_cert" not in files:
            raise ValidationError(
                f"Missing Barangay Endorsement Certificate for origin #{i + 1}"
            )


def precheck_new_application(validated_data: dict, files, user) -> dict:
    """Validate required files, file integrity, and OCR consistency for a new application.

    Never writes to PermitApplication / TransportOrigin / SubmittedDocument tables.
    Raises PrecheckRejectionError (HTTP 400) when confident mismatches are detected.
    """
    _check_required_new_application_files(validated_data, files, user)

    origins_data = validated_data.get("origins") or []
    origins_by_index: dict[int, OriginContext] = {}
    for idx, origin_data in enumerate(origins_data):
        pig_total = _compute_origin_pig_total(origin_data)
        if pig_total <= 0:
            raise ValidationError("At least one pig must be specified for transport.")
        brgy_obj = origin_data.get("barangay")
        brgy_name = getattr(brgy_obj, "name", "") or ""
        origins_by_index[idx] = OriginContext(
            index=idx,
            barangay_name=brgy_name,
            number_of_pigs=pig_total,
            source_farmer_name=(origin_data.get("source_farmer_name") or "").strip(),
        )

    app_ctx = ApplicationContext(
        destination=(validated_data.get("destination") or "").strip(),
        transport_date=validated_data.get("transport_date"),
        farmer_name=(user.get_full_name() or "").strip(),
    )

    items: list[PrecheckFileItem] = []
    for key, file_obj in files.items():
        _validate_uploaded_file(file_obj)

        if key.startswith("origin_"):
            parts = key.split("_")
            if len(parts) < 3:
                continue
            try:
                temp_index = int(parts[1])
            except ValueError:
                continue
            if temp_index < 0 or temp_index >= len(origins_data):
                continue
            doc_type = "_".join(parts[2:])
            origin_ctx = origins_by_index[temp_index]
            label = _format_doc_label(doc_type, origin_ctx.barangay_name, temp_index)
            origin_index = temp_index
        else:
            doc_type = key
            label = _format_doc_label(doc_type)
            origin_index = None

        file_bytes = _read_uploaded_bytes(file_obj)
        items.append(
            PrecheckFileItem(
                key=key,
                doc_type=doc_type,
                filename=getattr(file_obj, "name", f"{doc_type}.jpg"),
                file_bytes=file_bytes,
                label=label,
                origin_index=origin_index,
            )
        )

    result = precheck_application_documents(
        items=items,
        app_ctx=app_ctx,
        origins_by_index=origins_by_index,
        known_barangays=_get_known_barangays(),
    )
    if not result["valid"]:
        raise PrecheckRejectionError(result)
    return result


def precheck_existing_application(application, validated_data: dict, files, user) -> dict:
    """Validate uploaded replacement files AND unreplaced existing CIS/Endorsement docs
    against the proposed updates for resubmit / edit before touching the DB.
    """
    destination = (
        validated_data.get("destination")
        if "destination" in validated_data
        else application.destination
    ) or ""
    transport_date = (
        validated_data.get("transport_date")
        if "transport_date" in validated_data
        else application.transport_date
    )
    farmer_name = (user.get_full_name() or "").strip()
    app_ctx = ApplicationContext(
        destination=destination.strip(),
        transport_date=transport_date,
        farmer_name=farmer_name,
    )

    existing_origins_by_id = {
        orig.id: orig
        for orig in application.origins.select_related("barangay").prefetch_related("documents__ocr").order_by("id")
    }

    origins_by_index: dict[int, OriginContext] = {}
    origin_id_to_index: dict[int, int] = {}

    if "origins" in validated_data and validated_data["origins"] is not None:
        raw_origins = validated_data["origins"]
        for idx, origin_data in enumerate(raw_origins):
            origin_id = origin_data.get("id")
            existing = existing_origins_by_id.get(origin_id) if origin_id else None

            brgy_obj = origin_data.get("barangay") or (existing.barangay if existing else None)
            brgy_name = getattr(brgy_obj, "name", "") or ""
            source_name = (
                origin_data.get("source_farmer_name")
                if "source_farmer_name" in origin_data
                else (existing.source_farmer_name if existing else "")
            ) or ""

            # Compute updated pig total (falling back to existing values for partial updates)
            pig_fields_present = any(
                f in origin_data for f in (*models.TransportOrigin.PIG_FIELDS, "number_of_pigs")
            )
            if pig_fields_present:
                pig_total = _compute_origin_pig_total(origin_data)
            elif existing is not None:
                pig_total = existing.number_of_pigs
            else:
                pig_total = 0

            if pig_total <= 0:
                raise ValidationError("At least one pig must be specified for transport.")

            origins_by_index[idx] = OriginContext(
                index=idx,
                barangay_name=brgy_name,
                number_of_pigs=pig_total,
                source_farmer_name=source_name.strip(),
            )
            if existing is not None:
                origin_id_to_index[existing.id] = idx
    else:
        for idx, existing in enumerate(existing_origins_by_id.values()):
            origins_by_index[idx] = OriginContext(
                index=idx,
                barangay_name=existing.barangay.name if existing.barangay else "",
                number_of_pigs=existing.number_of_pigs,
                source_farmer_name=(existing.source_farmer_name or "").strip(),
            )
            origin_id_to_index[existing.id] = idx

    items: list[PrecheckFileItem] = []
    replaced_origin_docs: set[tuple[int, str]] = set()

    for key, file_obj in (files or {}).items():
        _validate_uploaded_file(file_obj)

        origin_index: int | None = None
        if key.startswith("origin_idx_"):
            parts = key.split("_")
            if len(parts) < 4:
                continue
            try:
                idx = int(parts[2])
            except ValueError:
                continue
            if idx not in origins_by_index:
                continue
            doc_type = "_".join(parts[3:])
            origin_index = idx
            label = _format_doc_label(doc_type, origins_by_index[idx].barangay_name, idx)
            replaced_origin_docs.add((idx, doc_type))
        elif key.startswith("origin_"):
            parts = key.split("_")
            if len(parts) < 3:
                continue
            try:
                orig_id = int(parts[1])
            except ValueError:
                continue
            doc_type = "_".join(parts[2:])
            idx = origin_id_to_index.get(orig_id)
            if idx is None:
                continue
            origin_index = idx
            label = _format_doc_label(doc_type, origins_by_index[idx].barangay_name, idx)
            replaced_origin_docs.add((idx, doc_type))
        else:
            doc_type = key
            label = _format_doc_label(doc_type)

        file_bytes = _read_uploaded_bytes(file_obj)
        items.append(
            PrecheckFileItem(
                key=key,
                doc_type=doc_type,
                filename=getattr(file_obj, "name", f"{doc_type}.jpg"),
                file_bytes=file_bytes,
                label=label,
                origin_index=origin_index,
            )
        )

    known_barangays = _get_known_barangays()
    result = precheck_application_documents(
        items=items,
        app_ctx=app_ctx,
        origins_by_index=origins_by_index,
        known_barangays=known_barangays,
    )
    issues = list(result["issues"])

    # Also cross-check unreplaced existing CIS / Endorsement docs that already have extracted OCR data
    if getattr(settings, "OCR_PRECHECK_ENABLED", True):
        for orig_id, idx in origin_id_to_index.items():
            existing_orig = existing_origins_by_id[orig_id]
            origin_ctx = origins_by_index[idx]
            for doc in existing_orig.documents.all():
                if doc.document_type not in ("cis", "endorsement_cert"):
                    continue
                if (idx, doc.document_type) in replaced_origin_docs:
                    continue
                ocr_obj = getattr(doc, "ocr", None)
                if not ocr_obj or not isinstance(ocr_obj.extracted_field, dict) or not ocr_obj.extracted_field:
                    continue
                eval_res = evaluate_document_validation(
                    doc.document_type,
                    ocr_obj.extracted_field,
                    origin=origin_ctx,
                    application=app_ctx,
                    known_barangays=known_barangays,
                )
                conflicts = eval_res["conflicts"]
                if conflicts:
                    fields = []
                    for field_key in conflicts.keys():
                        lbl = FIELD_LABELS.get(field_key, field_key.replace("_", " ").title())
                        if lbl not in fields:
                            fields.append(lbl)
                    issues.append(
                        {
                            "document_type": doc.document_type,
                            "document_label": _format_doc_label(
                                doc.document_type, origin_ctx.barangay_name, idx
                            ),
                            "origin_index": idx,
                            "fields": fields,
                            "details": list(conflicts.values()),
                        }
                    )

    if issues:
        raise PrecheckRejectionError(
            {
                "valid": False,
                "message": GENERAL_REJECTION_MESSAGE,
                "issues": issues,
                "results": result.get("results", []),
            }
        )
    return result
