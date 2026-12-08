import re

import django_filters
from django.db.models import Q, Value
from django.db.models.functions import Concat

from .models import PaymentHistory


class PaymentFilter(django_filters.FilterSet):
    status = django_filters.CharFilter(method="filter_status")
    method = django_filters.CharFilter(method="filter_method")
    search = django_filters.CharFilter(method="filter_search")
    start_date = django_filters.DateFilter(field_name="created_at__date", lookup_expr="gte")
    end_date = django_filters.DateFilter(field_name="created_at__date", lookup_expr="lte")

    class Meta:
        model = PaymentHistory
        fields = ["status", "method", "start_date", "end_date"]

    def filter_status(self, queryset, name, value):
        val = (value or "").strip()
        if not val or val.upper() == "ALL":
            return queryset
        statuses = [s.strip() for s in val.split(",") if s.strip()]
        if not statuses:
            return queryset
        status_q = Q()
        for s in statuses:
            status_q |= Q(status__iexact=s)
        return queryset.filter(status_q)

    def filter_method(self, queryset, name, value):
        val = (value or "").strip()
        if not val or val.upper() == "ALL":
            return queryset
        methods = [m.strip() for m in val.split(",") if m.strip()]
        if not methods:
            return queryset
        method_q = Q()
        for m in methods:
            method_q |= Q(method__iexact=m)
        return queryset.filter(method_q)

    def filter_search(self, queryset, name, value):
        query = (value or "").strip()
        if not query:
            return queryset

        clean_search = re.sub(r"^#?trx-", "", query, flags=re.IGNORECASE)
        id_filter = Q(id=int(clean_search)) if clean_search.isdigit() else Q()

        queryset = queryset.annotate(
            farmer_full_name=Concat(
                "issued_permit__application__farmer__first_name",
                Value(" "),
                "issued_permit__application__farmer__last_name",
            )
        )
        return queryset.filter(
            Q(or_number__icontains=query)
            | Q(issued_permit__permit_number__icontains=query)
            | Q(issued_permit__application__farmer__first_name__icontains=query)
            | Q(issued_permit__application__farmer__last_name__icontains=query)
            | Q(farmer_full_name__icontains=query)
            | Q(issued_permit__application__farmer__username__icontains=query)
            | Q(gateway_session_id__icontains=query)
            | Q(gateway_request_id__icontains=query)
            | Q(gateway_payment_id__icontains=query)
            | id_filter
        )
