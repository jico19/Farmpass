import re
from datetime import timedelta

import django_filters
from django.db.models import Q, Value
from django.db.models.functions import Concat
from django.utils import timezone

from .audit import AUDIT_CATEGORY_LABELS
from .models import AuditTrail, User


class UserFilter(django_filters.FilterSet):
    role = django_filters.CharFilter(field_name="role")
    verification_status = django_filters.CharFilter(field_name="verification_status")
    search = django_filters.CharFilter(method="filter_search")

    class Meta:
        model = User
        fields = ["role", "verification_status"]

    def filter_search(self, queryset, name, value):
        query = (value or "").strip()
        if not query:
            return queryset

        queryset = queryset.annotate(
            full_name=Concat("first_name", Value(" "), "last_name")
        )
        sql_q = (
            Q(username__icontains=query)
            | Q(first_name__icontains=query)
            | Q(last_name__icontains=query)
            | Q(full_name__icontains=query)
            | Q(address__icontains=query)
            | Q(barangay__name__icontains=query)
        )

        # User.phone_no is stored encrypted (EncryptedCharField), so SQL icontains
        # cannot match partial numbers. When the search contains digits, decrypt
        # and match phone numbers in Python against the scoped queryset.
        digits = re.sub(r"\D", "", query)
        if digits:
            phone_pks = [
                pk
                for pk, phone_no in queryset.values_list("pk", "phone_no")
                if phone_no and digits in re.sub(r"\D", "", phone_no)
            ]
            if phone_pks:
                sql_q |= Q(pk__in=phone_pks)

        return queryset.filter(sql_q)


class AuditTrailFilter(django_filters.FilterSet):
    search = django_filters.CharFilter(method="filter_search")
    category = django_filters.CharFilter(method="filter_category")
    date_range = django_filters.CharFilter(method="filter_date_range")

    class Meta:
        model = AuditTrail
        fields = ["action_type"]

    def filter_search(self, queryset, name, value):
        query = (value or "").strip()
        if not query:
            return queryset

        queryset = queryset.annotate(
            actor_full_name=Concat(
                "who_performed__first_name",
                Value(" "),
                "who_performed__last_name",
            )
        )
        search_q = (
            Q(what_performed__icontains=query)
            | Q(who_performed__username__icontains=query)
            | Q(who_performed__first_name__icontains=query)
            | Q(who_performed__last_name__icontains=query)
            | Q(actor_full_name__icontains=query)
        )
        if query.isdigit():
            search_q |= Q(id=int(query))

        return queryset.filter(search_q)

    def filter_category(self, queryset, name, value):
        cat = (value or "").strip().lower()
        if not cat or cat == "all":
            return queryset
        if cat not in AUDIT_CATEGORY_LABELS:
            return queryset.none()
        return queryset.filter(category=cat)

    def filter_date_range(self, queryset, name, value):
        preset = (value or "").strip().lower()
        if not preset or preset == "all":
            return queryset

        today = timezone.localdate()
        if preset == "today":
            return queryset.filter(when_performed__date=today)
        if preset == "7days":
            return queryset.filter(when_performed__date__gte=today - timedelta(days=6))
        if preset == "month":
            return queryset.filter(
                when_performed__year=today.year,
                when_performed__month=today.month,
            )
        return queryset
