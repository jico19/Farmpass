from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError, PermissionDenied
from apps.api.models import Notification, AuditTrail
from .. import models, serializers
from .permit import resubmit_permit, _complete_submitted_application, _reuse_precheck_ocr
from .precheck import precheck_existing_application

_ST = models.PermitApplication.Status

_VALID_STATUS_TRANSITIONS = {
    _ST.DRAFT: [
        _ST.SUBMITTED,           # application.create
        _ST.OCR_VALIDATED,       # OCR task may observe DRAFT (on_commit race)
        _ST.MANUAL,              # same race
        _ST.CANCELLED,           # farmer cancel
    ],
    _ST.SUBMITTED: [
        _ST.OCR_VALIDATED,       # check_all_documents_complete
        _ST.MANUAL,              # check_all_documents_complete
        _ST.FORWARDED_TO_OPV,    # approve_application
        _ST.RESUBMISSION,        # reject_application (Agri return)
        _ST.CANCELLED,           # farmer cancel
    ],
    _ST.OCR_VALIDATED: [
        _ST.SUBMITTED,           # farmer edit resets for mandatory OCR re-run
        _ST.FORWARDED_TO_OPV,    # approve_application
        _ST.RESUBMISSION,        # reject_application
        _ST.CANCELLED,           # farmer cancel
    ],
    _ST.MANUAL: [
        _ST.SUBMITTED,           # farmer edit resets for mandatory OCR re-run
        _ST.FORWARDED_TO_OPV,    # approve_application
        _ST.RESUBMISSION,        # reject_application
        _ST.CANCELLED,           # farmer cancel
    ],
    _ST.RESUBMISSION: [
        _ST.SUBMITTED,           # resubmit_application (Agri rejection)
        _ST.CANCELLED,           # farmer cancel
    ],
    _ST.FORWARDED_TO_OPV: [
        _ST.OPV_VALIDATED,       # approve_opv_validation
        _ST.OPV_REJECTED,        # handle_opv_rejection
    ],
    _ST.OPV_VALIDATED: [
        _ST.PAYMENT_PENDING,     # issue_permit
    ],
    _ST.OPV_REJECTED: [
        _ST.FORWARDED_TO_OPV,    # resubmit_application (OPV rejection)
    ],
    _ST.PAYMENT_PENDING: [
        _ST.RELEASED,            # payment release paths
    ],
    _ST.RELEASED: [],            # terminal
    _ST.CANCELLED: [],           # terminal
    _ST.PERMIT_ISSUED: [],       # deprecated — never a source or target
}

# A state absent from the map keys (e.g. RELEASED or PERMIT_ISSUED) has an
# empty allowed list and accepts nothing.

def handle_application_status_change(application, new_status, reason=None):
    if application.status == new_status:
        return

    allowed = _VALID_STATUS_TRANSITIONS.get(application.status, [])
    if new_status not in allowed:
        raise ValidationError(
            f"Invalid status transition: '{application.status}' → '{new_status}'. "
            f"Allowed transitions from '{application.status}': {sorted(allowed)}"
        )

    if new_status in {models.PermitApplication.Status.PAYMENT_PENDING, models.PermitApplication.Status.RELEASED}:
        from .mao import require_mao_confirmation
        require_mao_confirmation(application)

    application.status = new_status
    application.save()

    Status = models.PermitApplication.Status
    from apps.dashboard.services import invalidate_dashboard_caches
    invalidate_dashboard_caches(
        farmer_id=application.farmer_id,
        include_agri=True,
        include_opv=True,
        include_all_inspectors=(new_status == Status.RELEASED),
        include_transport_volume=(new_status == Status.RELEASED),
    )

    app_id = application.application_id

    # Queue SMS status update task (replaces sms signals)
    monitored_statuses = [
        Status.FORWARDED_TO_OPV,
        Status.RESUBMISSION,
        Status.OPV_VALIDATED,
        Status.OPV_REJECTED,
        Status.PERMIT_ISSUED,
        Status.PAYMENT_PENDING,
        Status.RELEASED,
    ]
    if new_status in monitored_statuses:
        from apps.sms.task import send_via_status
        transaction.on_commit(
            lambda app_pk=application.id, target=new_status: send_via_status.enqueue(
                app_pk, target_status=target
            )
        )

    # When a permit is officially released (payment confirmed), deduct from HogSurvey.
    if new_status == Status.RELEASED:
        from .permit import deduct_hog_survey_for_application
        deduct_hog_survey_for_application(application)

    notification_map = {
        Status.OPV_VALIDATED: (
            Notification.Type.SUCCESS,
            Notification.Section.APPLICATIONS,
            'OPV Validation Approved',
            f'Your application #{app_id} has been validated by OPV and is pending MAO certificate confirmation and permit issuance.',
        ),
        Status.OPV_REJECTED: (
            Notification.Type.WARNING,
            Notification.Section.APPLICATIONS,
            'Application Rejected',
            f'Your application #{app_id} was rejected. Reason: {reason}.',
        ),
        Status.RESUBMISSION: (
            Notification.Type.WARNING,
            Notification.Section.APPLICATIONS,
            'Correction Required',
            f'Your application #{app_id} needs corrections. Please check the remarks: {reason}.',
        ),
        Status.PAYMENT_PENDING: (
            Notification.Type.INFO,
            Notification.Section.PAYMENTS,
            'Permit is Ready',
            f'Your application #{app_id} is ready! Please complete payment.',
        ),
        Status.RELEASED: (
            Notification.Type.SUCCESS,
            Notification.Section.PAYMENTS,
            'Payment Confirmed — Documents Unlocked',
            f'Your payment for #{app_id} has been confirmed!',
        ),
    }

    if new_status == Status.FORWARDED_TO_OPV:
        from apps.api.models import User
        opv_users = User.objects.filter(role="Opv")
        opv_notifications = [
            Notification(
                recipient=opv_user,
                type=Notification.Type.INFO,
                section=Notification.Section.APPLICATIONS,
                title="Application Forwarded for Review",
                message=f"Application #{app_id} was approved by MAO and forwarded to OPV for health validation."
            )
            for opv_user in opv_users
        ]
        if opv_notifications:
            Notification.objects.bulk_create(opv_notifications)

    if new_status == Status.OPV_VALIDATED:
        from apps.api.models import User
        agri_users = User.objects.filter(role="Agri")
        agri_notifications = [
            Notification(
                recipient=agri_user,
                type=Notification.Type.INFO,
                section=Notification.Section.APPLICATIONS,
                title="OPV Validation Approved — Action Required",
                message=f"Application #{app_id} was validated by OPV and is ready for MAO certificate confirmation and permit issuance."
            )
            for agri_user in agri_users
        ]
        if agri_notifications:
            Notification.objects.bulk_create(agri_notifications)

    if new_status in notification_map:
        notif_type, notif_section, title, message = notification_map[new_status]
        Notification.objects.create(
            recipient=application.farmer,
            type=notif_type,
            section=notif_section,
            title=title,
            message=message,
        )

def approve_application(application, user, remarks):
    """
    Agri officer approval to forward the application to OPV and auto-generate AIC.

    Signatories are not chosen here — every generated PDF reads the current
    Settings > Signatories roster (see ``resolve_signatory``).
    """
    if user.role != "Agri":
        raise PermissionDenied("Only Agri officers can approve applications.")

    approvable_statuses = [
        models.PermitApplication.Status.SUBMITTED,
        models.PermitApplication.Status.OCR_VALIDATED,
        models.PermitApplication.Status.MANUAL,
    ]

    if application.status not in approvable_statuses:
        raise ValidationError(
            f"Cannot approve an application with status '{application.status}'."
        )

    with transaction.atomic():
        # Lock application record against concurrent approval / race conditions
        app_locked = (
            models.PermitApplication.objects.select_for_update()
            .get(pk=application.pk)
        )
        if app_locked.status not in approvable_statuses:
            raise ValidationError(
                f"Cannot approve application: status already changed to '{app_locked.status}'."
            )

        unreviewed = [
            doc for doc in models.SubmittedDocument.objects.filter(origin__application=app_locked)
            if not doc.sha256 or not doc.reviewed_at or doc.reviewed_sha256 != doc.sha256
        ]
        if unreviewed:
            raise ValidationError(
                "All attached documents must be reviewed by MAO staff before approval."
            )

        # Ensure AIC number and issue timestamp on application
        if not app_locked.aic_number:
            from .numbers import get_aic_number
            app_locked.aic_number = get_aic_number(app_locked)
            app_locked.aic_issued_at = timezone.now()
            app_locked.save(update_fields=["aic_number", "aic_issued_at"])
        elif not app_locked.aic_issued_at:
            app_locked.aic_issued_at = timezone.now()
            app_locked.save(update_fields=["aic_issued_at"])

        handle_application_status_change(app_locked, models.PermitApplication.Status.FORWARDED_TO_OPV)

        # The AIC accompanies the application sent to OPV.
        from apps.documents.services import generate_aic_pdf
        transaction.on_commit(
            lambda: generate_aic_pdf.enqueue(
                permit_application_id=application.pk,
                issued_by_user_id=user.pk
            )
        )

        # Create notification for the farmer
        Notification.objects.create(
            recipient=application.farmer,
            type=Notification.Type.SUCCESS,
            section=Notification.Section.APPLICATIONS,
            title="Animal Inspection Certificate (AIC) Issued",
            message=(
                f"Your permit application #{app_locked.application_id} has been approved by MAO (AIC #{app_locked.aic_number}) and forwarded to OPV for provincial validation.\n\nRemarks: {remarks}"
                if remarks
                else f"Your permit application #{app_locked.application_id} has been approved by MAO (AIC #{app_locked.aic_number}) and forwarded to OPV."
            ),
        )

        # --- Formal Audit Entry ---
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[AGRI OFFICER REVIEW] - Application #{app_locked.application_id} approved. AIC #{app_locked.aic_number} generated and forwarded to OPV.",
            when_performed=timezone.now(),
        )

def reject_application(application, user, remarks):
    """
    Agri officer rejection - sends application back for resubmission.
    """
    if user.role != "Agri":
        raise PermissionDenied("Only Agri officers can reject applications.")

    rejectable_statuses = [
        models.PermitApplication.Status.SUBMITTED,
        models.PermitApplication.Status.OCR_VALIDATED,
        models.PermitApplication.Status.MANUAL,
    ]

    if application.status not in rejectable_statuses:
        raise ValidationError(
            f"Cannot reject an application with status '{application.status}'."
        )

    if not remarks:
        raise ValidationError("Remarks are required when rejecting an application.")

    with transaction.atomic():
        handle_application_status_change(application, models.PermitApplication.Status.RESUBMISSION, reason=remarks)

        # --- Formal Audit Entry ---
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[AGRI OFFICER REVIEW] - Application #{application.application_id} returned for resubmission. Reason: {remarks}.",
            when_performed=timezone.now(),
        )

def resubmit_application(application, user, serializer_data, files):
    """
    Farmer resubmission - allows updating details and documents for rejected applications.
    """
    if user.role != "Farmer":
        raise PermissionDenied("Only farmers can resubmit their applications.")

    # Guard: Only allow resubmission if status is RESUBMISSION or OPV_REJECTED
    if application.status not in [
        models.PermitApplication.Status.RESUBMISSION,
        models.PermitApplication.Status.OPV_REJECTED
    ]:
        raise ValidationError(
            f"Cannot resubmit an application with status '{application.status}'."
        )

    # Validate payload and pre-check uploaded/existing docs BEFORE touching DB
    serializer = serializers.PermitApplicationWriteSerializer(
        application, data=serializer_data, partial=True
    )
    serializer.is_valid(raise_exception=True)
    precheck_existing_application(application, serializer.validated_data, files, user)

    with transaction.atomic():
        # Update basic application data if provided
        serializer.save()

        # Handle document updates/replacements
        if files:
            resubmit_permit(
                files=files,
                application=application,
                user=user,
            )

        # Set status based on who rejected it
        if application.status == models.PermitApplication.Status.OPV_REJECTED:
            handle_application_status_change(application, models.PermitApplication.Status.FORWARDED_TO_OPV)
        else:
            handle_application_status_change(application, models.PermitApplication.Status.SUBMITTED)

        transaction.on_commit(lambda: _complete_submitted_application(application.id))

        # --- Formal Audit Entry ---
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[FARMER RESUBMISSION] - Application #{application.application_id} resubmitted with updated information/documents.",
            when_performed=timezone.now(),
        )


def edit_application(application, user, serializer_data, files):
    """
    Farmer pre-endorsement edit - allows updating details (e.g. pig counts,
    destination, transport date, origins) and optionally replacing documents
    before MAO endorses the application to OPV.

    Always resets status to SUBMITTED, clears prior review stamps and OCR
    results, and enqueues a mandatory OCR re-run for all attached documents.
    """
    if user.role != "Farmer" or application.farmer != user:
        raise PermissionDenied("Only the requesting farmer can edit this application.")

    editable_statuses = [
        _ST.DRAFT,
        _ST.SUBMITTED,
        _ST.OCR_VALIDATED,
        _ST.MANUAL,
    ]

    if application.is_checked or application.status not in editable_statuses:
        raise ValidationError(
            f"Application cannot be edited while in status '{application.status}'."
        )

    from apps.ocr.tasks import extract_document_info
    from apps.maps.models import Barangay
    from .permit import replace_application_documents

    # Validate payload and pre-check uploaded/existing docs BEFORE holding DB locks or mutating rows
    serializer = serializers.PermitApplicationWriteSerializer(
        application, data=serializer_data, partial=True
    )
    serializer.is_valid(raise_exception=True)
    precheck_existing_application(application, serializer.validated_data, files, user)

    with transaction.atomic():
        app_locked = (
            models.PermitApplication.objects.select_for_update()
            .get(pk=application.pk)
        )
        if app_locked.is_checked or app_locked.status not in editable_statuses:
            raise ValidationError(
                f"Application cannot be edited: status already changed to '{app_locked.status}'."
            )

        serializer.instance = app_locked
        serializer.save()

        replaced_doc_ids = set()
        if files:
            replaced_doc_ids = set(replace_application_documents(files=files, application=app_locked))

        # Ensure every origin has required CIS (and Endorsement Cert if outside Sariaya)
        destination_upper = (app_locked.destination or "").upper()
        endorsement_required = "SARIAYA" not in destination_upper
        origins = list(app_locked.origins.order_by("id"))
        if not origins:
            raise ValidationError("Application must have at least one transport origin.")

        for idx, origin in enumerate(origins, start=1):
            doc_types = set(
                models.SubmittedDocument.objects.filter(origin=origin).values_list(
                    "document_type", flat=True
                )
            )
            if "cis" not in doc_types:
                raise ValidationError(
                    f"Missing Certificate of Inspection and Stewardship (CIS) for origin #{idx}."
                )
            if endorsement_required and "endorsement_cert" not in doc_types:
                raise ValidationError(
                    f"Missing Barangay Endorsement Certificate for origin #{idx}."
                )

        # Mandatory OCR re-run & review invalidation across all attached documents
        all_docs_qs = models.SubmittedDocument.objects.filter(
            origin__application=app_locked
        )
        doc_ids = list(all_docs_qs.values_list("id", flat=True))
        models.OCRValidationResult.objects.filter(document_id__in=doc_ids).delete()
        all_docs_qs.update(reviewed_by=None, reviewed_at=None, reviewed_sha256="")

        known_barangays = list(Barangay.objects.values_list("name", flat=True)) if replaced_doc_ids else None
        reused_ids = set()
        if replaced_doc_ids:
            for doc in all_docs_qs.filter(id__in=replaced_doc_ids).select_related(
                "origin__barangay", "origin__application__farmer"
            ):
                if _reuse_precheck_ocr(doc, known_barangays=known_barangays):
                    reused_ids.add(doc.id)

        if app_locked.status != _ST.SUBMITTED:
            handle_application_status_change(app_locked, _ST.SUBMITTED)
        else:
            from apps.dashboard.services import invalidate_dashboard_caches
            invalidate_dashboard_caches(
                farmer_id=app_locked.farmer_id,
                include_agri=True,
                include_opv=False,
            )

        for d_id in doc_ids:
            if d_id in reused_ids:
                continue
            transaction.on_commit(
                lambda d_id=d_id: extract_document_info.enqueue(d_id)
            )

        if reused_ids:
            transaction.on_commit(lambda: _complete_submitted_application(app_locked.id))

        Notification.objects.create(
            type=Notification.Type.INFO,
            section=Notification.Section.APPLICATIONS,
            recipient=user,
            title="Application Updated",
            message=(
                f"Your application #{app_locked.application_id} has been updated "
                "and queued for OCR re-validation."
            ),
        )

        agri_users = models.User.objects.filter(role="Agri")
        agri_notifs = [
            Notification(
                recipient=admin,
                type=Notification.Type.INFO,
                section=Notification.Section.APPLICATIONS,
                title="Application Edited by Farmer",
                message=(
                    f"Permit request #{app_locked.application_id} was edited by "
                    f"{user.get_full_name() or user.username} and is undergoing OCR re-validation."
                ),
            )
            for admin in agri_users
        ]
        if agri_notifs:
            Notification.objects.bulk_create(agri_notifs)

        AuditTrail.objects.create(
            who_performed=user,
            what_performed=(
                f"[APPLICATION EDITED] - Application #{app_locked.application_id} "
                "updated by farmer. Status reset to SUBMITTED for mandatory OCR re-validation."
            ),
            when_performed=timezone.now(),
        )

def cancel_application(application, user):
    """
    Farmer application cancellation.
    Allowed only if the user is the requesting farmer, application is not checked,
    and status is prior to OPV forwarding.
    """
    if user.role != "Farmer" or application.farmer != user:
        raise PermissionDenied("Only the requesting farmer can cancel this application.")

    if application.is_checked or application.status not in [
        _ST.DRAFT, _ST.SUBMITTED, _ST.OCR_VALIDATED, _ST.MANUAL, _ST.RESUBMISSION
    ]:
        raise ValidationError("Application cannot be cancelled because it has already been checked or processed by MAO staff.")

    with transaction.atomic():
        handle_application_status_change(application, _ST.CANCELLED)

        # Notify Agri staff of cancellation
        agri_users = models.User.objects.filter(role="Agri")
        cancel_notifs = [
            Notification(
                recipient=admin,
                type=Notification.Type.INFO,
                section=Notification.Section.APPLICATIONS,
                title="Application Cancelled",
                message=f"Permit request #{application.application_id} was cancelled by the farmer."
            )
            for admin in agri_users
        ]
        if cancel_notifs:
            Notification.objects.bulk_create(cancel_notifs)

        AuditTrail.objects.create(
            who_performed=user,
            what_performed=f"[APPLICATION CANCELLED] - Application #{application.application_id} was cancelled by farmer.",
            when_performed=timezone.now(),
        )
