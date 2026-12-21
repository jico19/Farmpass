import logging
import uuid
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError, PermissionDenied
from apps.api.models import Notification, AuditTrail, User
from apps.ocr.tasks import extract_document_info
from apps.ocr.precheck import get_cached_precheck_extraction
from apps.ocr.validators import (
    evaluate_document_validation,
    validate_handlers_license,
    validate_transport_carrier,
    check_all_documents_complete,
)
from apps.maps.models import Barangay
from copy import deepcopy
from .. import models, serializers

logger = logging.getLogger(__name__)


def _reuse_precheck_ocr(doc, known_barangays=None):
    """Populate OCRValidationResult directly from fresh pre-check cache if available."""
    if not doc.sha256:
        return False
    cached = get_cached_precheck_extraction(doc.document_type, doc.sha256)
    if not cached:
        return False
    extracted = deepcopy(cached.get('extracted') or {})
    if not isinstance(extracted, dict) or not any(v is not None and v != '' for v in extracted.values()):
        return False
    provider = cached.get('provider') or 'ocrspace'
    eval_res = evaluate_document_validation(
        doc.document_type,
        extracted,
        origin=doc.origin,
        known_barangays=known_barangays,
    )
    all_errors = eval_res['all_errors']
    models.OCRValidationResult.objects.update_or_create(
        document=doc,
        defaults={
            'extracted_field': extracted,
            'status': 'MANUAL' if all_errors else 'PASSED',
            'remarks': all_errors if all_errors else {'general': 'All fields validated successfully.'},
            'provider': provider,
        },
    )
    return True


def _reuse_profile_ocr(doc, profile_doc):
    """Snapshot extraction from the verified file being attached, without provider calls."""
    fields = profile_doc.extracted_data
    if not (profile_doc.is_verified and profile_doc.ocr_status == 'PROCESSED'
            and isinstance(fields, dict) and any(fields.values())):
        return False
    validator = (validate_handlers_license if doc.document_type == 'handlers_license'
                 else validate_transport_carrier)
    fields = deepcopy(fields)
    errors = validator(fields)
    models.OCRValidationResult.objects.update_or_create(
        document=doc,
        defaults={'extracted_field': fields, 'status': 'MANUAL' if errors else 'PASSED',
                  'remarks': errors or {'general': 'Reused verified profile extraction.'},
                  'provider': 'profile_reuse'},
    )
    return True


def _complete_submitted_application(application_id):
    # Do not move an application backwards after cancellation or OPV forwarding.
    if models.PermitApplication.objects.filter(pk=application_id, status='SUBMITTED').exists():
        check_all_documents_complete(application_id)

def create_permit(files, application, user):
    origins = list(application.origins.all())
    if not origins:
        raise ValidationError("Application has no transport origins.")

    required_common = ['handlers_license', 'transport_carrier_reg']
    COMMON_DOC_TYPES = ('handlers_license', 'transport_carrier_reg')
    user_farmer_docs = {
        doc.document_type: doc for doc in getattr(user, 'farmer_documents', []).all()
    } if hasattr(user, 'farmer_documents') else {}

    auto_attached_docs = {}
    for req in required_common:
        if req not in files:
            if req in user_farmer_docs and user_farmer_docs[req].file:
                auto_attached_docs[req] = user_farmer_docs[req].file
            else:
                raise ValidationError(f"Missing required document: {req.replace('_', ' ').title()}")

    # Endorsement Certificate is only required for transport OUTSIDE Sariaya municipality
    destination_upper = (application.destination or '').upper()
    endorsement_required = 'SARIAYA' not in destination_upper

    for i in range(len(origins)):
        if f'origin_{i}_cis' not in files:
            raise ValidationError(f"Missing Certificate of Inspection and Stewardship (CIS) for origin #{i+1}")
        if endorsement_required and f'origin_{i}_endorsement_cert' not in files:
            raise ValidationError(f"Missing Barangay Endorsement Certificate for origin #{i+1}")

    document_ids = []
    known_barangays = list(Barangay.objects.values_list("name", flat=True))

    # Map temporary origin index from request to actual DB ID
    # Since we saved the application and origins first, we can map them
    for key, file in files.items():
        if key.startswith('origin_'):
            parts = key.split('_')
            temp_index = int(parts[1])
            doc_type = '_'.join(parts[2:])
            origin = origins[temp_index]
        else:
            # Common documents linked to the first origin (or handled appropriately)
            doc_type = key
            origin = origins[0]

        serializer = serializers.SubmittedDocumentWriteSerializer(data={
            'origin': origin.id,
            'document_type': doc_type,
            'file': file
        })
        serializer.is_valid(raise_exception=True)
        doc = serializer.save()
        if not _reuse_precheck_ocr(doc, known_barangays=known_barangays):
            document_ids.append(doc.id)

        if doc_type in COMMON_DOC_TYPES:
            models.PermitApplicationDocument.objects.update_or_create(
                application=application,
                document_type=doc_type,
                defaults={'file': doc.file}
            )

    # Save auto-attached verified documents
    for doc_type, file_field in auto_attached_docs.items():
        if not models.SubmittedDocument.objects.filter(origin=origins[0], document_type=doc_type).exists():
            doc = models.SubmittedDocument.objects.create(
                origin=origins[0],
                document_type=doc_type,
                file=file_field
            )
            if not _reuse_profile_ocr(doc, user_farmer_docs[doc_type]):
                document_ids.append(doc.id)

        models.PermitApplicationDocument.objects.update_or_create(
            application=application,
            document_type=doc_type,
            defaults={'file': file_field}
        )

    Notification.objects.create(
        type=Notification.Type.INFO,
        recipient=user,
        title="Application Submitted",
        message=f"Your application #{application.application_id} has been submitted successfully."
    )

    # Notify MAO staff of new permit request
    agri_users = User.objects.filter(role="Agri")
    for admin in agri_users:
        Notification.objects.create(
            type=Notification.Type.INFO,
            recipient=admin,
            title="New Permit Request",
            message=f"New permit request #{application.application_id} submitted by {user.get_full_name() or user.username}."
        )

    for d_id in document_ids:
        transaction.on_commit(lambda d_id=d_id: extract_document_info.enqueue(d_id))

    transaction.on_commit(lambda: _complete_submitted_application(application.id))

def replace_application_documents(files, application):
    """
    Updates or attaches replacement documents linked to an application's origins.
    Returns the list of updated/created SubmittedDocument IDs.
    """
    document_ids = []
    origins = list(application.origins.order_by('id'))

    if not origins:
        raise ValidationError("Application has no transport origins. Cannot update documents.")

    for key, file in files.items():
        if key.startswith('origin_idx_'):
            parts = key.split('_')
            if len(parts) < 4:
                continue
            try:
                origin_index = int(parts[2])
            except ValueError:
                continue
            if origin_index < 0 or origin_index >= len(origins):
                continue
            doc_type = '_'.join(parts[3:])
            origin = origins[origin_index]
        elif key.startswith('origin_'):
            parts = key.split('_')
            if len(parts) < 3:
                continue
            origin_id = parts[1]
            doc_type = '_'.join(parts[2:])
            origin = get_object_or_404(models.TransportOrigin, id=origin_id, application=application)
        else:
            # Common documents linked to the first origin
            doc_type = key
            origin = origins[0]

        existing_doc = models.SubmittedDocument.objects.filter(origin=origin, document_type=doc_type).first()

        if existing_doc:
            serializer = serializers.SubmittedDocumentWriteSerializer(existing_doc, data={
                'origin': origin.id,
                'document_type': doc_type,
                'file': file
            })
        else:
            serializer = serializers.SubmittedDocumentWriteSerializer(data={
                'origin': origin.id,
                'document_type': doc_type,
                'file': file
            })

        serializer.is_valid(raise_exception=True)
        doc = serializer.save()
        document_ids.append(doc.id)

        if doc_type in ('handlers_license', 'transport_carrier_reg'):
            models.PermitApplicationDocument.objects.update_or_create(
                application=application,
                document_type=doc_type,
                defaults={'file': doc.file},
            )

        # Clear OCR results for updated documents
        models.OCRValidationResult.objects.filter(document=doc).delete()

    return document_ids


def resubmit_permit(files, application, user):
    """
    Handles the logic for resubmitting an application.
    Updates existing documents linked to origins.
    """
    document_ids = replace_application_documents(files=files, application=application)
    known_barangays = list(Barangay.objects.values_list("name", flat=True))

    uncached_ids = []
    for doc in models.SubmittedDocument.objects.filter(id__in=document_ids).select_related("origin__barangay", "origin__application__farmer"):
        if not _reuse_precheck_ocr(doc, known_barangays=known_barangays):
            uncached_ids.append(doc.id)

    for d_id in uncached_ids:
        transaction.on_commit(lambda d_id=d_id: extract_document_info.enqueue(d_id))
    
    Notification.objects.create(
        type=Notification.Type.INFO,
        recipient=user,
        title="Application Resubmitted",
        message=f"Your application #{application.application_id} has been resubmitted successfully."
    )

def verify_permit(qr_token, user):
    """
    Verification endpoint used by the Inspector App to scan QR codes.
    Takes the qr_token and returns the associated permit details if valid.
    """
    if user.role not in ["Agri", "Opv", "Inspector", "Farmer"]:
        raise PermissionDenied("Unauthorized")

    issued_permit_instance = models.IssuedPermit.objects.filter(qr_token=qr_token).first()
    if issued_permit_instance is None and user.role in ["Agri", "Opv", "Inspector"]:
        issued_permit_instance = get_object_or_404(
            models.IssuedPermit, application__application_id=qr_token
        )
    elif issued_permit_instance is None:
        issued_permit_instance = get_object_or_404(models.IssuedPermit, qr_token=qr_token)
    application_instance = issued_permit_instance.application

    if user.role == "Farmer" and application_instance.farmer != user:
        raise PermissionDenied("You do not have permission to access another farmer's permit.")

    if (application_instance.status != models.PermitApplication.Status.RELEASED
            or not issued_permit_instance.is_paid):
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[FIELD INSPECTION] - Security QR Code scan failed for Application #{application_instance.application_id}. Result: NOT_RELEASED.",
            when_performed=timezone.now(),
        )
        raise ValidationError({
            "error": "This permit has not been released for transport."
        })

    if issued_permit_instance.valid_until < timezone.localdate():
        # Audit failure
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[FIELD INSPECTION] - Security QR Code scan failed for Application #{application_instance.application_id}. Result: EXPIRED.",
            when_performed=timezone.now(),
        )
        raise ValidationError({
            "error": "This permit has expired. Transport is no longer authorized.",
            "expired_at": issued_permit_instance.valid_until,
        })

    if application_instance.is_checked:
        return application_instance, issued_permit_instance, True

    # --- Formal Audit Entry ---
    AuditTrail.objects.create(
        who_performed=user,
        what_performed=f"[FIELD INSPECTION] - Security QR Code scan performed for Application #{application_instance.application_id}. Result: VERIFIED.",
        when_performed=timezone.now(),
    )

    # 1. Notify Agri and Opv via system notifications
    admin_users = User.objects.filter(role__in=["Agri", "Opv"])
    for admin in admin_users:
        Notification.objects.create(
            recipient=admin,
            type=Notification.Type.INFO,
            title="Permit Scanned",
            message=f"Permit #{application_instance.application_id} has been scanned and verified by {user.get_full_name() or user.username}.",
        )

    # 2. Notify Farmer via SMS
    farmer = application_instance.farmer
    try:
        if farmer.phone_no and getattr(farmer, 'receive_sms', True):
            from apps.sms.task import send_scan_notification_sms
            timestamp_str = timezone.localtime().strftime('%Y-%m-%d %I:%M %p')
            transaction.on_commit(lambda: send_scan_notification_sms.enqueue(
                farmer.phone_no,
                application_instance.application_id,
                timestamp_str
            ))
    except Exception as e:
        logger.warning("Failed to enqueue scan SMS for farmer: %s", e)

    # 3. Notify Source Farmers via SMS
    try:
        from apps.sms.task import send_source_farmer_scan_sms
        timestamp_str = timezone.localtime().strftime('%Y-%m-%d %I:%M %p')
        notified_numbers = set()
        if farmer.phone_no:
            notified_numbers.add(farmer.phone_no)

        for origin in application_instance.origins.all():
            s_phone = (origin.source_phone_no or "").strip()
            if s_phone and s_phone not in notified_numbers:
                notified_numbers.add(s_phone)
                s_name = origin.source_farmer_name or ""
                transaction.on_commit(lambda p=s_phone, n=s_name: send_source_farmer_scan_sms.enqueue(
                    p,
                    application_instance.application_id,
                    n,
                    timestamp_str
                ))
    except Exception as e:
        logger.warning("Failed to enqueue scan SMS for source farmers: %s", e)

    return application_instance, issued_permit_instance, False

def issue_permit(application, user, permit_fee=None):
    if user.role != "Agri":
        raise PermissionDenied("Only Agri officers can issue permits.")

    # Guard: Ensure the application has been validated by OPV
    if application.status != models.PermitApplication.Status.OPV_VALIDATED:
        raise ValidationError(
            f"Cannot issue permit for application with status: {application.status}. It must be OPV_VALIDATED."
        )

    if permit_fee is None:
        permit_fee = models.MunicipalConfig.get_fee()

    with transaction.atomic():
        app_locked = (
            models.PermitApplication.objects.select_for_update().get(pk=application.pk)
        )
        if app_locked.status != models.PermitApplication.Status.OPV_VALIDATED:
            raise ValidationError(
                f"Cannot issue permit for application with status: {app_locked.status}. It must be OPV_VALIDATED."
            )
        if models.IssuedPermit.objects.filter(application=app_locked).exists():
            raise ValidationError("A permit has already been issued for this application.")
        from .mao import require_mao_confirmation
        require_mao_confirmation(app_locked)

        issued_permit = models.IssuedPermit.objects.create(
            permit_number=uuid.uuid4().hex[:13].upper(),
            application=app_locked,
            issued_by=user,
            qr_token=uuid.uuid4(),
            permit_fee=permit_fee,
        )

        # Advance status to Payment Pending
        from .application import handle_application_status_change
        handle_application_status_change(app_locked, models.PermitApplication.Status.PAYMENT_PENDING)

        # --- Formal Audit Entry ---
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[PERMIT ISSUANCE] - Final Transport Permit {issued_permit.permit_number} issued for Application #{application.application_id} by {user.get_full_name()}. Status: PAYMENT_PENDING.",
            when_performed=timezone.now(),
        )
    return issued_permit

def get_issued_permit_details(application, user):
    # Ownership check for Farmer
    if user.role == "Farmer" and application.farmer != user:
        raise PermissionDenied("Unauthorized access to this permit.")

    # Guard: Check if OPV validation exists
    try:
        opv_docs_instance = application.opv_validation
    except models.OPVValidation.DoesNotExist:
        raise ValidationError(
            "OPV validation records not found for this application.", code="not_found"
        )

    # Guard: Check if IssuedPermit exists
    try:
        issued_permit_instance = application.issued_permit
    except models.IssuedPermit.DoesNotExist:
        raise ValidationError(
            "No permit has been issued for this application.", code="not_found"
        )

    # Guard: Only allow retrieval if paid
    if application.status != models.PermitApplication.Status.RELEASED:
        from .mao import require_mao_confirmation
        require_mao_confirmation(application)
    if not issued_permit_instance.is_paid:
        raise PermissionDenied("This permit has not been paid for yet.")

    return opv_docs_instance, issued_permit_instance


def deduct_hog_survey_for_application(application):
    """
    Deducts pig counts from HogSurvey for all origins of a RELEASED application.
    Matches the specific source farmer in the barangay for the permit's transport_date
    quarter/year if registered in HogSurvey; otherwise falls back to the latest survey
    for that barangay in the same quarter/year.
    Clamps counts to 0 and does not invent fake records.
    """
    from apps.maps.models import HogSurvey

    target_date = application.transport_date or timezone.localdate()
    target_year = target_date.year
    target_quarter = (target_date.month - 1) // 3 + 1

    with transaction.atomic():
        for origin in application.origins.all():
            target_survey = None
            farmer_name = (origin.source_farmer_name or "").strip()

            # 1. Try matching the specific source farmer in the same quarter, then same year
            if farmer_name:
                target_survey = HogSurvey.objects.select_for_update().filter(
                    barangay=origin.barangay,
                    survey_date__year=target_year,
                    survey_date__quarter=target_quarter,
                    farmer_name__iexact=farmer_name,
                ).order_by('-survey_date', '-pk').first()

                if not target_survey:
                    target_survey = HogSurvey.objects.select_for_update().filter(
                        barangay=origin.barangay,
                        survey_date__year=target_year,
                        farmer_name__iexact=farmer_name,
                    ).order_by('-survey_date', '-pk').first()

            # 2. Fallback to latest survey for the barangay in the same quarter, then same year
            if not target_survey:
                target_survey = HogSurvey.objects.select_for_update().filter(
                    barangay=origin.barangay,
                    survey_date__year=target_year,
                    survey_date__quarter=target_quarter,
                ).order_by('-survey_date', '-pk').first()

            if not target_survey:
                target_survey = HogSurvey.objects.select_for_update().filter(
                    barangay=origin.barangay,
                    survey_date__year=target_year,
                ).order_by('-survey_date', '-pk').first()

            if not target_survey:
                logger.warning(
                    f"deduct_hog_survey: No survey record found for barangay '{origin.barangay.name}' "
                    f"in {target_year} Q{target_quarter}. Skipping deduction for origin #{origin.pk}."
                )
                continue

            # Decrement counts safely without going below 0
            for field in models.TransportOrigin.PIG_FIELDS:
                origin_value = getattr(origin, field)
                setattr(target_survey, field, max(0, getattr(target_survey, field) - origin_value))
            target_survey.total_pigs = sum(
                getattr(target_survey, field) for field in models.TransportOrigin.PIG_FIELDS
            )
            target_survey.save()
            logger.info(
                f"Successfully deducted stock from HogSurvey #{target_survey.pk} "
                f"({target_survey.barangay.name} - {target_survey.farmer_name or 'General'}) "
                f"for origin #{origin.pk}."
            )
