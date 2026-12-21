from rest_framework import status
from rest_framework.response import Response
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError, PermissionDenied, MethodNotAllowed
from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.utils import timezone
from apps.api.base import BaseModelViewSet
from apps.api.services import get_farmer_kyc_state
from ..filters import PermitApplicationFilter
from .. import models, serializers, services

class PermitApplicationViewSet(BaseModelViewSet):
    queryset = models.PermitApplication.objects.all()
    filterset_class = PermitApplicationFilter
    http_method_names = ["get", "post", "put", "patch", "head", "options"]

    def destroy(self, request, *args, **kwargs):
        raise MethodNotAllowed("DELETE", detail="Permit applications cannot be deleted. Use the cancel endpoint instead.")

    def perform_update(self, serializer):
        app = self.get_object()
        editable_statuses = [
            models.PermitApplication.Status.DRAFT,
            models.PermitApplication.Status.RESUBMISSION,
        ]
        if self.request.user.role == "Farmer" and app.status not in editable_statuses:
            raise ValidationError(
                f"Application cannot be modified while in status '{app.status}'. Only drafts and resubmissions are editable."
            )
        serializer.save()

    def get_serializer_class(self):
        if self.action == "list":
            return serializers.PermitApplicationListSerializer
        elif self.action in ["retrieve", "verify"]:
            return serializers.PermitApplicationDetailSerializer
        elif self.action in ["create", "update", "partial_update", "pre_validate"]:
            return serializers.PermitApplicationWriteSerializer
        else:
            return serializers.PermitApplicationListSerializer

    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return models.PermitApplication.objects.none()

        if user.role == "Farmer":
            qs = models.PermitApplication.objects.filter(farmer=user)

        elif user.role == "Agri":
            qs = models.PermitApplication.objects.all()

        elif user.role == "Opv":
            qs = models.PermitApplication.objects.filter(
                status__in=[
                    models.PermitApplication.Status.FORWARDED_TO_OPV,
                    models.PermitApplication.Status.OPV_REJECTED,
                    models.PermitApplication.Status.OPV_VALIDATED,
                ]
            )

        elif user.role == "Admin":
            qs = models.PermitApplication.objects.all()

        else:
            qs = models.PermitApplication.objects.none()

        return qs.select_related(
            "farmer", "farmer__barangay", "issued_permit", "opv_validation", "mao_confirmed_by"
        ).prefetch_related(
            Prefetch(
                "origins",
                queryset=models.TransportOrigin.objects.select_related("barangay")
                .order_by("id")
                .prefetch_related(
                    Prefetch(
                        "documents",
                        queryset=models.SubmittedDocument.objects.select_related("ocr").order_by("id"),
                    )
                ),
            ),
        )

    @action(detail=False, methods=["get"])
    def summary(self, request):
        """
        API Endpoint: GET /application/summary/
        Returns role-scoped application counts for KPI cards without downloading all rows.
        """
        qs = self.get_queryset()
        today = timezone.localdate()
        st = models.PermitApplication.Status
        agg = qs.aggregate(
            total=Count("id"),
            needs_review=Count(
                "id",
                filter=Q(status__in=[st.SUBMITTED, st.MANUAL, st.OCR_VALIDATED]),
            ),
            at_opv=Count("id", filter=Q(status=st.FORWARDED_TO_OPV)),
            opv_approved=Count("id", filter=Q(status=st.OPV_VALIDATED)),
            payment_pending=Count("id", filter=Q(status=st.PAYMENT_PENDING)),
            ready_for_permit=Count("id", filter=Q(status=st.RELEASED)),
            active_permits=Count(
                "id",
                filter=Q(
                    status=st.RELEASED,
                    is_checked=False,
                    issued_permit__is_paid=True,
                    issued_permit__valid_until__gte=today,
                ),
            ),
            waiting_for_farmer=Count(
                "id",
                filter=Q(status__in=[st.PAYMENT_PENDING, st.RESUBMISSION, st.OPV_REJECTED]),
            ),
        )
        return Response(agg, status=status.HTTP_200_OK)

    def _parse_bracket_data(self, data):
        """
        Helper to parse origins[i][field] style keys from FormData/QueryDict.
        """
        origins_data = []
        i = 0
        while f"origins[{i}][barangay]" in data:
            origin = {
                "barangay": data.get(f"origins[{i}][barangay]"),
                "source_farmer_name": data.get(f"origins[{i}][source_farmer_name]", ""),
                "source_phone_no": data.get(f"origins[{i}][source_phone_no]", ""),
            }
            # Parse pig types and counts if present
            for field in [*models.TransportOrigin.PIG_FIELDS, "number_of_pigs"]:
                key = f"origins[{i}][{field}]"
                if key in data:
                    origin[field] = data.get(key)

            # Include ID if present (for updates)
            if f"origins[{i}][id]" in data:
                origin["id"] = data.get(f"origins[{i}][id]")

            origins_data.append(origin)
            i += 1
        return origins_data

    @action(detail=False, methods=["post"], url_path="pre-validate")
    def pre_validate(self, request):
        """
        Stateless document cross-check endpoint (POST /application/pre-validate/).
        Validates form data and uploaded documents concurrently via OCR without
        creating or mutating any PermitApplication / SubmittedDocument records.
        """
        if request.user.role != "Farmer":
            return Response(
                {"error": "Only farmers can validate permit applications."},
                status=status.HTTP_403_FORBIDDEN,
            )

        app_id = request.data.get("application_id")
        if app_id:
            application_instance = models.PermitApplication.objects.filter(
                pk=app_id, farmer=request.user
            ).first()
            if not application_instance:
                return Response(
                    {"error": "Application not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )

            data = {}
            for field in ("destination", "transport_date", "purpose"):
                if field in request.data:
                    data[field] = request.data.get(field)
            parsed_origins = self._parse_bracket_data(request.data)
            if parsed_origins:
                data["origins"] = parsed_origins

            serializer = self.get_serializer(application_instance, data=data, partial=True)
            serializer.is_valid(raise_exception=True)
            services.precheck_existing_application(
                application_instance,
                serializer.validated_data,
                request.FILES,
                request.user,
            )
            return Response({"valid": True}, status=status.HTTP_200_OK)

        if not get_farmer_kyc_state(request.user)["can_create_application"]:
            return Response(
                {
                    "error": "Account not verified",
                    "detail": "Your account must be verified by the Municipal Agriculture Office before you can apply for a permit. Please submit your required licenses for verification.",
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        data = {
            "destination": request.data.get("destination"),
            "transport_date": request.data.get("transport_date"),
            "purpose": request.data.get("purpose"),
            "origins": self._parse_bracket_data(request.data),
        }

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)

        if not request.FILES:
            return Response(
                {
                    "error": "Validation failed",
                    "detail": "At least one document is required.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        services.precheck_new_application(
            validated_data=serializer.validated_data,
            files=request.FILES,
            user=request.user,
        )
        return Response({"valid": True}, status=status.HTTP_200_OK)

    def create(self, request, *args, **kwargs):
        """
        Create a new permit application with nested origins parsed from FormData.
        """
        if request.user.role != "Farmer":
            return Response(
                {"error": "Only farmers can submit new applications."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not get_farmer_kyc_state(request.user)["can_create_application"]:
            return Response(
                {
                    "error": "Account not verified",
                    "detail": "Your account must be verified by the Municipal Agriculture Office before you can apply for a permit. Please submit your required licenses for verification.",
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        # Construct payload for serializer
        data = {
            "destination": request.data.get("destination"),
            "transport_date": request.data.get("transport_date"),
            "purpose": request.data.get("purpose"),
            "origins": self._parse_bracket_data(request.data),
        }

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)

        if not request.FILES:
            return Response(
                {
                    "error": "Validation failed",
                    "detail": "At least one document is required.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Stateless OCR cross-check BEFORE touching the database
        services.precheck_new_application(
            validated_data=serializer.validated_data,
            files=request.FILES,
            user=request.user,
        )

        with transaction.atomic():
            application = serializer.save(farmer=request.user)

            # Link documents using the saved application and files
            services.create_permit(
                files=request.FILES, application=application, user=request.user
            )

            services.handle_application_status_change(
                application, models.PermitApplication.Status.SUBMITTED
            )

        return Response(
            {"msg": "Application submitted successfully", "id": application.pk},
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        """
        Agri officer approval to forward the application to OPV.

        Signatories are not part of this step — generated documents read the
        current Settings > Signatories roster when they are rendered.
        """
        application_instance = self.get_object()
        remarks = request.data.get("remarks", "").strip()

        services.approve_application(
            application=application_instance,
            user=request.user,
            remarks=remarks,
        )
        return Response(
            {"msg": "Application approved and forwarded to OPV"},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="confirm-mao-certificate")
    def confirm_mao_certificate(self, request, pk=None):
        from ..services.mao import confirm_mao_certificate
        if request.user.role != "Agri":
            raise PermissionDenied("Only Agri officers can confirm MAO Certificates.")
        application = confirm_mao_certificate(
            self.get_object(), request.user,
            confirmed=request.data.get("confirmed"), reference=request.data.get("reference"),
        )
        return Response(serializers.PermitApplicationDetailSerializer(
            application, context=self.get_serializer_context(),
        ).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        """
        Agri officer rejection - sends application back for resubmission.
        """
        application_instance = self.get_object()
        remarks = request.data.get("remarks", "").strip()

        services.reject_application(
            application=application_instance,
            user=request.user,
            remarks=remarks
        )
        return Response(
            {"msg": "Application rejected and returned for resubmission"},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"])
    def resubmit(self, request, pk=None):
        """
        Farmer resubmission - allows updating details and documents for rejected applications.
        """
        application_instance = self.get_object()

        # Construct payload for serializer — only include fields supplied in the request
        # so partial resubmits never overwrite fields with None or wipe existing origins.
        data = {}
        for field in ("destination", "transport_date", "purpose"):
            if field in request.data:
                data[field] = request.data.get(field)
        parsed_origins = self._parse_bracket_data(request.data)
        if parsed_origins:
            data["origins"] = parsed_origins

        services.resubmit_application(
            application=application_instance,
            user=request.user,
            serializer_data=data,
            files=request.FILES,
        )
        return Response(
            {"msg": "Application resubmitted successfully"},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"])
    def edit(self, request, pk=None):
        """
        Farmer pre-endorsement edit - allows updating details and documents
        before MAO endorses the application to OPV, triggering mandatory OCR re-run.
        """
        application_instance = self.get_object()

        data = {}
        for field in ("destination", "transport_date", "purpose"):
            if field in request.data:
                data[field] = request.data.get(field)
        parsed_origins = self._parse_bracket_data(request.data)
        if parsed_origins:
            data["origins"] = parsed_origins

        services.edit_application(
            application=application_instance,
            user=request.user,
            serializer_data=data,
            files=request.FILES,
        )
        return Response(
            {"msg": "Application updated and queued for OCR re-validation"},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        """
        Farmer cancellation of their application.
        """
        application_instance = self.get_object()
        services.cancel_application(
            application=application_instance,
            user=request.user
        )
        return Response(
            {"msg": "Application cancelled successfully"},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["get"])
    def verify(self, request, pk=None):
        """
        Verification endpoint used by the Inspector App to scan QR codes.
        Takes the qr_token as 'pk' and returns the associated permit details if valid.
        """
        try:
            application_instance, issued_permit, is_already_checked = services.verify_permit(
                qr_token=pk,
                user=request.user
            )

            serializer = self.get_serializer(application_instance)
            data = serializer.data
            data["valid_until"] = issued_permit.valid_until
            if is_already_checked:
                data["is_checked"] = True

            return Response(data, status=status.HTTP_200_OK)
        except PermissionDenied as e:
            return Response(
                {"error": e.detail if hasattr(e, "detail") else str(e)},
                status=status.HTTP_403_FORBIDDEN,
            )
        except ValidationError as e:
            detail = getattr(e, "detail", str(e))
            if isinstance(detail, dict) and "error" in detail:
                return Response(detail, status=status.HTTP_400_BAD_REQUEST)
            return Response(
                {"error": "Invalid token"},
                status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as e:
            return Response(
                {"error": "Invalid token"},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=True, methods=["get"])
    def aic(self, request, pk=None):
        """
        Endpoint to retrieve details and URL of the Animal Inspection Certificate (AIC).
        """
        application = self.get_object()
        if not application.aic_pdf:
            return Response(
                {"error": "Animal Inspection Certificate (AIC) has not been generated yet."},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response(
            {
                "aic_number": application.aic_number,
                "aic_pdf": request.build_absolute_uri(application.aic_pdf.url),
                "aic_issued_at": application.aic_issued_at,
                "application_id": application.application_id,
            },
            status=status.HTTP_200_OK,
        )
