import re
import logging
import unicodedata
from datetime import datetime
from difflib import SequenceMatcher
from django.db import transaction
from django.utils import timezone
from apps.permits import models as permits
from apps.api import models as api
from .parsers import parse_date

logger = logging.getLogger(__name__)

_ROMAN_TO_ARABIC = {
    'I': '1',
    'II': '2',
    'III': '3',
    'IV': '4',
    'V': '5',
    'VI': '6',
    'VII': '7',
    'VIII': '8',
    'IX': '9',
    'X': '10',
}

_ORDINAL_TO_DIGIT = {
    '1ST': '1',
    '2ND': '2',
    '3RD': '3',
    '4TH': '4',
    '5TH': '5',
    '6TH': '6',
    '7TH': '7',
    '8TH': '8',
    '9TH': '9',
    '10TH': '10',
}

_NAME_STOPWORDS = {
    'MR', 'MRS', 'MS', 'DR', 'ENGR', 'ATTY', 'HON',
    'JR', 'SR', 'II', 'III', 'IV', 'V',
}

_DEST_STOPWORDS = {
    'BRGY', 'BARANGAY', 'BGY', 'CITY', 'MUNICIPALITY', 'PROVINCE', 'OF',
    'QUEZON', 'PHILIPPINES', 'SLAUGHTERHOUSE', 'ABATTOIR', 'PUBLIC',
    'MARKET', 'MEAT', 'SHOP', 'TRADING', 'FARM', 'POB', 'POBLACION',
    'ST', 'STREET', 'PUROK', 'SITIO', 'ZONE', 'DIST', 'DISTRICT',
    'PROVINCIAL', 'MUNICIPAL', 'ROAD', 'AVE', 'AVENUE', 'HIGHWAY',
}


def _strip_accents(value: str) -> str:
    return ''.join(
        ch for ch in unicodedata.normalize('NFKD', value or '')
        if not unicodedata.combining(ch)
    )


def normalize_barangay(value: str) -> str:
    """Normalize barangay names so format differences (Brgy./Roman numerals/ordinals) match."""
    if not value:
        return ''
    text = _strip_accents(str(value)).upper()
    text = re.sub(r'[^A-Z0-9\s]', ' ', text)
    # Strip municipality/province tails if present
    text = re.sub(r'\b(?:SARIAYA|QUEZON|PHILIPPINES)\b.*$', '', text)
    tokens = [t for t in text.split() if t]
    # Remove leading barangay prefixes
    while tokens and tokens[0] in {'BRGY', 'BARANGAY', 'BGY'}:
        tokens.pop(0)

    normalized = []
    for tok in tokens:
        if tok == 'POB':
            normalized.append('POBLACION')
        elif tok == 'STA':
            normalized.append('SANTA')
        elif tok == 'STO':
            normalized.append('SANTO')
        elif tok in _ORDINAL_TO_DIGIT:
            normalized.append(_ORDINAL_TO_DIGIT[tok])
        elif tok in _ROMAN_TO_ARABIC:
            normalized.append(_ROMAN_TO_ARABIC[tok])
        else:
            normalized.append(tok)
    return ' '.join(normalized).strip()


def _extract_numeric_tokens(normalized_text: str) -> list[str]:
    return [t for t in normalized_text.split() if t.isdigit()]


def barangays_match(extracted_brgy: str, declared_brgy: str) -> bool:
    """Lenient barangay comparison tolerating prefixes, Roman numerals, and 1-char typos."""
    norm_ext = normalize_barangay(extracted_brgy)
    norm_dec = normalize_barangay(declared_brgy)
    if not norm_ext or not norm_dec:
        return True
    if norm_ext == norm_dec:
        return True

    # If both carry explicit district/zone numbers (e.g. Janagdong 1 vs Janagdong 2), numbers must agree
    ext_nums = _extract_numeric_tokens(norm_ext)
    dec_nums = _extract_numeric_tokens(norm_dec)
    if ext_nums and dec_nums and ext_nums != dec_nums:
        return False

    # Token-boundary containment (avoids 'POBLACION 1' matching 'POBLACION 10')
    ext_tokens = norm_ext.split()
    dec_tokens = norm_dec.split()
    if set(dec_tokens).issubset(set(ext_tokens)) or set(ext_tokens).issubset(set(dec_tokens)):
        # Guard against matching solely on a single generic word like 'SAN' or 'SANTA'
        overlap = set(ext_tokens) & set(dec_tokens)
        non_generic = overlap - {'SAN', 'SANTA', 'SANTO', 'DEL', 'DE', 'LA', 'LAS', 'LOS'}
        if non_generic and (not ext_nums or not dec_nums or ext_nums == dec_nums):
            return True

    # Fuzzy ratio for minor OCR character typos (e.g. LUTUCAN vs LUTUCAM)
    return SequenceMatcher(None, norm_ext, norm_dec).ratio() >= 0.84


def _name_tokens(value: str) -> list[str]:
    if not value:
        return []
    text = _strip_accents(str(value)).upper()
    text = re.sub(r'[^A-Z\s]', ' ', text)
    return [
        tok for tok in text.split()
        if len(tok) >= 2 and tok not in _NAME_STOPWORDS
    ]


def names_match(extracted_name: str, candidate_names: list[str]) -> bool:
    """Lenient person-name match against any non-empty candidate name.

    Tolerates LAST, FIRST ordering, middle initials, accents (Ñ/N), and minor OCR typos.
    Returns True if no usable candidate names exist (avoiding false rejections).
    """
    ext_tokens = _name_tokens(extracted_name)
    if not ext_tokens:
        return True

    usable_candidates = [_name_tokens(name) for name in (candidate_names or [])]
    usable_candidates = [tokens for tokens in usable_candidates if tokens]
    if not usable_candidates:
        return True

    for cand_tokens in usable_candidates:
        shorter, longer = (
            (ext_tokens, cand_tokens)
            if len(ext_tokens) <= len(cand_tokens)
            else (cand_tokens, ext_tokens)
        )
        matched = 0
        for tok in shorter:
            best = max(SequenceMatcher(None, tok, other).ratio() for other in longer)
            if best >= 0.78:
                matched += 1
        if len(shorter) <= 2:
            if matched == len(shorter):
                return True
        else:
            if matched >= 2 and (matched / len(shorter)) >= 0.60:
                return True
        # Full-string fuzzy check (catches concatenated words like DELACRUZ vs DELA CRUZ)
        full_ext = ''.join(ext_tokens)
        full_cand = ''.join(cand_tokens)
        if SequenceMatcher(None, full_ext, full_cand).ratio() >= 0.82:
            return True

    return False


def destinations_match(extracted_dest: str, declared_dest: str) -> bool:
    """Lenient destination comparison checking for any meaningful location token overlap."""
    if not extracted_dest or not declared_dest:
        return True

    def _loc_tokens(val: str) -> list[str]:
        cleaned = _strip_accents(str(val)).upper()
        cleaned = re.sub(r'[^A-Z0-9\s]', ' ', cleaned)
        return [t for t in cleaned.split() if len(t) >= 3 and t not in _DEST_STOPWORDS]

    ext_tokens = _loc_tokens(extracted_dest)
    dec_tokens = _loc_tokens(declared_dest)
    if not ext_tokens or not dec_tokens:
        return True

    for et in ext_tokens:
        for dt in dec_tokens:
            if et == dt or SequenceMatcher(None, et, dt).ratio() >= 0.82:
                return True
    return False


def _coerce_int(value):
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    try:
        return int(str(value).strip())
    except (ValueError, TypeError):
        return None


def _extract_origin_context(application_origin, application=None, farmer=None):
    app = application or getattr(application_origin, 'application', None)
    farmer_obj = farmer or getattr(app, 'farmer', None)

    farmer_name = getattr(app, 'farmer_name', None) or ''
    if not farmer_name and farmer_obj is not None:
        if hasattr(farmer_obj, 'get_full_name'):
            farmer_name = (farmer_obj.get_full_name() or '').strip()
        else:
            farmer_name = f"{getattr(farmer_obj, 'first_name', '')} {getattr(farmer_obj, 'last_name', '')}".strip()

    barangay_name = getattr(application_origin, 'barangay_name', None)
    if not barangay_name and application_origin is not None:
        brgy_obj = getattr(application_origin, 'barangay', None)
        barangay_name = getattr(brgy_obj, 'name', '') if brgy_obj else ''

    return {
        'number_of_pigs': getattr(application_origin, 'number_of_pigs', None),
        'barangay_name': (barangay_name or '').strip(),
        'source_farmer_name': (getattr(application_origin, 'source_farmer_name', '') or '').strip(),
        'transport_date': getattr(app, 'transport_date', None),
        'destination': (getattr(app, 'destination', '') or '').strip(),
        'farmer_name': farmer_name.strip(),
    }


def _find_cis_barangay_candidate(extracted: dict, declared_brgy: str, known_barangays=None) -> str | None:
    """Return an explicit barangay string extracted from a CIS document, if any."""
    direct = (extracted.get('barangay') or '').strip()
    if direct:
        return direct

    origin_text = (extracted.get('origin') or '').strip()
    if not origin_text:
        return None

    # If the declared barangay itself already appears in origin_text, no conflict
    if declared_brgy and barangays_match(origin_text, declared_brgy):
        return declared_brgy

    # Explicit 'Brgy. X' / 'Barangay X' mention inside the origin field
    m = re.search(
        r'\b(?:BARANGAY|BRGY\.?|BGY\.?)\s+([A-Za-z0-9\s\-\.]+?)(?:,|\bSARIAYA\b|\bQUEZON\b|$)',
        origin_text,
        re.IGNORECASE,
    )
    if m:
        return m.group(1).strip(' ,.-')

    # Check if origin_text explicitly mentions a different known Sariaya barangay
    if known_barangays:
        norm_origin = normalize_barangay(origin_text)
        origin_tokens = set(norm_origin.split())
        for brgy in known_barangays:
            norm_known = normalize_barangay(brgy)
            if not norm_known:
                continue
            known_tokens = set(norm_known.split())
            if known_tokens.issubset(origin_tokens) and not barangays_match(brgy, declared_brgy):
                return brgy

    return None


def evaluate_document_validation(
    doc_type: str,
    extracted: dict,
    *,
    origin=None,
    application=None,
    farmer=None,
    known_barangays=None,
) -> dict:
    """Evaluate extracted document fields and separate hard conflicts from soft warnings.

    - ``conflicts``: confident mismatches against declared form data (or expired licenses).
      Used to auto-reject submissions before touching the DB.
    - ``warnings``: unreadable / missing fields that should NOT auto-reject on their own,
      but still route the document to MANUAL review if submitted.
    - ``all_errors``: union of conflicts and warnings (for backward-compatible callers).
    """
    extracted = extracted or {}
    conflicts: dict[str, str] = {}
    warnings: dict[str, str] = {}
    ctx = _extract_origin_context(origin, application=application, farmer=farmer)
    today = datetime.today()

    if doc_type == 'handlers_license':
        required_fields = [
            'name_of_applicant', 'business_name',
            'address', 'date_of_issuance', 'date_of_expiration', 'registration_number',
        ]
        for field in required_fields:
            if not extracted.get(field):
                warnings[field] = 'Field could not be extracted.'

        expiry = parse_date(extracted.get('date_of_expiration', ''))
        if expiry is None:
            warnings['date_of_expiration'] = 'Could not parse expiration date.'
        elif expiry < today:
            conflicts['date_of_expiration'] = (
                f'Document is expired as of {expiry.strftime("%B %d, %Y")}.'
            )

        applicant_name = extracted.get('name_of_applicant')
        if applicant_name and ctx['farmer_name'] and not names_match(applicant_name, [ctx['farmer_name']]):
            conflicts['name_of_applicant'] = (
                f"Handler's License name ({applicant_name}) does not match account holder ({ctx['farmer_name']})."
            )

    elif doc_type == 'transport_carrier_reg':
        required_fields = [
            'license_number', 'name_of_applicant', 'business_name', 'address',
            'plate_no', 'maker_brand', 'body_type',
            'date_of_issuance', 'date_of_expiration',
        ]
        for field in required_fields:
            if not extracted.get(field):
                warnings[field] = 'Field could not be extracted.'

        expiry = parse_date(extracted.get('date_of_expiration', ''))
        if expiry is None:
            warnings['date_of_expiration'] = 'Could not parse expiration date.'
        elif expiry < today:
            conflicts['date_of_expiration'] = (
                f'Document is expired as of {expiry.strftime("%B %d, %Y")}.'
            )

        plate = (extracted.get('plate_no') or '').strip().upper()
        if plate:
            valid_plate = re.match(r'^[A-Z]{1,4}[\s\-]?\d{3,4}[A-Z]?$', plate)
            if not valid_plate:
                warnings['plate_no'] = f'Plate number format looks invalid: {plate}'

        applicant_name = extracted.get('name_of_applicant')
        if applicant_name and ctx['farmer_name'] and not names_match(applicant_name, [ctx['farmer_name']]):
            conflicts['name_of_applicant'] = (
                f"Carrier Registration name ({applicant_name}) does not match account holder ({ctx['farmer_name']})."
            )

    elif doc_type == 'traders_pass':
        if not extracted.get('license_number'):
            warnings['license_number'] = 'TrPASS code could not be extracted.'
        if not extracted.get('date_of_issuance'):
            warnings['date_of_issuance'] = 'Issue date could not be extracted.'

    elif doc_type == 'cis':
        count = _coerce_int(extracted.get('number_of_animals'))
        if count is None:
            warnings['number_of_animals'] = 'Pig count could not be extracted.'
        elif ctx['number_of_pigs'] is not None and count != ctx['number_of_pigs']:
            conflicts['number_of_animals'] = (
                f'CIS pig count ({count}) does not match the declared '
                f"{ctx['number_of_pigs']} pigs for this origin."
            )

        if ctx['barangay_name']:
            cis_brgy = _find_cis_barangay_candidate(
                extracted, ctx['barangay_name'], known_barangays=known_barangays
            )
            if cis_brgy and not barangays_match(cis_brgy, ctx['barangay_name']):
                conflicts['barangay'] = (
                    f"CIS barangay ({cis_brgy}) does not match origin barangay ({ctx['barangay_name']})."
                )

        shipment_date = extracted.get('shipment_date')
        transport_date = ctx['transport_date']
        if not shipment_date:
            warnings['shipment_date'] = 'Shipment date could not be extracted.'
        else:
            parsed_shipped = None
            try:
                parsed_shipped = datetime.strptime(str(shipment_date), '%Y-%m-%d').date()
            except ValueError:
                dt_fallback = parse_date(str(shipment_date))
                if dt_fallback:
                    parsed_shipped = dt_fallback.date()
            if parsed_shipped is None:
                warnings['shipment_date'] = f'Could not parse shipment date: {shipment_date}.'
            elif transport_date and abs((parsed_shipped - transport_date).days) > 3:
                conflicts['shipment_date'] = (
                    f'Shipment date ({parsed_shipped}) is more than 3 days from '
                    f'the transport date ({transport_date}).'
                )

        extracted_dest = extracted.get('destination')
        if not extracted_dest:
            warnings['destination'] = 'Destination could not be extracted.'
        elif ctx['destination'] and not destinations_match(extracted_dest, ctx['destination']):
            conflicts['destination'] = (
                f"CIS destination ({extracted_dest}) does not match declared destination ({ctx['destination']})."
            )

        proprietor = extracted.get('proprietor_name')
        if not proprietor:
            warnings['proprietor_name'] = 'Proprietor/shipper name could not be extracted.'
        else:
            name_candidates = [n for n in (ctx['farmer_name'], ctx['source_farmer_name']) if n]
            if name_candidates and not names_match(proprietor, name_candidates):
                conflicts['proprietor_name'] = (
                    f'CIS shipper name ({proprietor}) does not match the applicant or source farmer.'
                )

    elif doc_type == 'endorsement_cert':
        count = _coerce_int(extracted.get('number_of_animals'))
        if count is None:
            warnings['number_of_animals'] = 'Pig count could not be extracted from endorsement certificate.'
        elif ctx['number_of_pigs'] is not None and count != ctx['number_of_pigs']:
            conflicts['number_of_animals'] = (
                f'Endorsement pig count ({count}) does not match the declared '
                f"{ctx['number_of_pigs']} pigs for this origin."
            )

        extracted_brgy = extracted.get('barangay')
        if not extracted_brgy:
            warnings['barangay'] = 'Barangay could not be extracted from endorsement certificate.'
        elif ctx['barangay_name'] and not barangays_match(extracted_brgy, ctx['barangay_name']):
            conflicts['barangay'] = (
                f"Endorsement barangay ({extracted_brgy}) does not match origin barangay ({ctx['barangay_name']})."
            )

        hauler = extracted.get('hauler_name')
        raiser = extracted.get('raiser_name')
        name_candidates = [n for n in (ctx['farmer_name'], ctx['source_farmer_name']) if n]
        if hauler and name_candidates and not names_match(hauler, name_candidates):
            conflicts['hauler_name'] = (
                f'Endorsement hauler name ({hauler}) does not match the applicant or source farmer.'
            )
        if raiser and ctx['source_farmer_name']:
            raiser_candidates = [n for n in (ctx['source_farmer_name'], ctx['farmer_name']) if n]
            if not names_match(raiser, raiser_candidates):
                conflicts['raiser_name'] = (
                    f"Endorsement swine raiser ({raiser}) does not match declared source farmer ({ctx['source_farmer_name']})."
                )

        if not extracted.get('official_name'):
            warnings['official_name'] = 'Barangay Official / Punong Barangay name could not be extracted.'

    all_errors = {**warnings, **conflicts}
    return {
        'conflicts': conflicts,
        'warnings': warnings,
        'all_errors': all_errors,
    }


def validate_handlers_license(extracted: dict, farmer=None) -> dict:
    """Validate extracted fields for Handler's License."""
    return evaluate_document_validation(
        'handlers_license', extracted, farmer=farmer
    )['all_errors']


def validate_transport_carrier(extracted: dict, farmer=None) -> dict:
    """Validate extracted fields for Transport Carrier Registration."""
    return evaluate_document_validation(
        'transport_carrier_reg', extracted, farmer=farmer
    )['all_errors']


def validate_traders_pass(extracted: dict) -> dict:
    """Validate extracted fields for Trader's Pass."""
    return evaluate_document_validation('traders_pass', extracted)['all_errors']


def validate_cis(extracted: dict, application_origin, known_barangays=None) -> dict:
    """Cross-check extracted CIS fields against a TransportOrigin."""
    return evaluate_document_validation(
        'cis',
        extracted,
        origin=application_origin,
        known_barangays=known_barangays,
    )['all_errors']


def validate_endorsement_cert(extracted: dict, application_origin) -> dict:
    """Cross-check extracted Endorsement Certificate fields against a TransportOrigin."""
    return evaluate_document_validation(
        'endorsement_cert',
        extracted,
        origin=application_origin,
    )['all_errors']



def check_all_documents_complete(application_id: int) -> bool:
    """Checks if all documents for an application have been processed by OCR.

    Updates application status to OCR_VALIDATED or MANUAL and triggers notifications.
    Uses select_for_update to avoid race conditions.
    """
    try:
        with transaction.atomic():
            application = permits.PermitApplication.objects.select_for_update().get(id=application_id)

            # Never rewind applications that have already moved past initial submission
            if application.status not in (
                permits.PermitApplication.Status.DRAFT,
                permits.PermitApplication.Status.SUBMITTED,
            ):
                return False

            total_docs = permits.SubmittedDocument.objects.filter(origin__application=application).count()
            ocr_results = permits.OCRValidationResult.objects.filter(
                document__origin__application=application
            )
            total_ocr_results = ocr_results.count()

            if total_ocr_results < total_docs:
                return False

            manual_docs = ocr_results.filter(status='MANUAL')
            old_status = application.status

            if manual_docs.exists():
                new_status = permits.PermitApplication.Status.MANUAL
                if old_status != new_status:
                    application.status = new_status
                    application.save()

                    api.Notification.objects.create(
                        type=api.Notification.Type.WARNING,
                        recipient=application.farmer,
                        title='Application Under Manual Review',
                        message=f'Your application #{application.application_id} requires manual review by an Agri Officer due to document validation issues.'
                    )

                    agri_officers = api.User.objects.filter(role='Agri')
                    if agri_officers.exists():
                        manual_types = [r.document.get_document_type_display() for r in manual_docs]
                        api.Notification.objects.bulk_create([
                            api.Notification(
                                type=api.Notification.Type.INFO,
                                recipient=officer,
                                title='Manual Review Required',
                                message=f'Application #{application.application_id} from {application.farmer.get_full_name()} requires manual review for: {", ".join(manual_types)}.'
                            )
                            for officer in agri_officers
                        ])

                    api.AuditTrail.objects.create(
                        what_performed=f"[OCR AUTOMATION] - Application #{application.application_id} flagged for MANUAL REVIEW due to extraction errors/validation failures.",
                        when_performed=timezone.now()
                    )

            else:
                new_status = permits.PermitApplication.Status.OCR_VALIDATED
                if old_status != new_status:
                    application.status = new_status
                    application.save()

                    api.Notification.objects.create(
                        type=api.Notification.Type.SUCCESS,
                        recipient=application.farmer,
                        title='Documents Validated Successfully',
                        message=f'All documents for application #{application.application_id} have passed automated validation.'
                    )

                    agri_officers = api.User.objects.filter(role='Agri')
                    if agri_officers.exists():
                        api.Notification.objects.bulk_create([
                            api.Notification(
                                type=api.Notification.Type.INFO,
                                recipient=officer,
                                title='New Application Ready for Review',
                                message=f'Application #{application.application_id} from {application.farmer.get_full_name()} has passed OCR validation and is ready for review.'
                            )
                            for officer in agri_officers
                        ])

                    api.AuditTrail.objects.create(
                        what_performed=f"[OCR AUTOMATION] - Application #{application.application_id} documents successfully validated. Status updated to OCR_VALIDATED.",
                        when_performed=timezone.now()
                    )

            return True

    except permits.PermitApplication.DoesNotExist:
        logger.error(f"PermitApplication with ID {application_id} not found.")
        return False
    except Exception as e:
        logger.error(f"Error in check_all_documents_complete: {str(e)}")
        return False
