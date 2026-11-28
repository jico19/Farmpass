from rest_framework.filters import BaseFilterBackend

LATEST_FIELDS = {
    "api.farmerdocument": "uploaded_at",
    "api.user": "date_joined",
    "inspector.inspectorlogs": "scanned_at",
    "payment.paymenthistory": "created_at",
    "permits.issuedpermit": "date_issued",
    "permits.ocrvalidationresult": "validated_at",
    "permits.opvvalidation": "validated_at",
}


class LatestFirstFilterBackend(BaseFilterBackend):
    def filter_queryset(self, request, queryset, view):
        if getattr(view, "ordering", None) or queryset.model._meta.ordering:
            return queryset

        field = LATEST_FIELDS.get(queryset.model._meta.label_lower)
        if not field:
            return queryset

        return queryset.order_by(f"-{field}", "-pk")
