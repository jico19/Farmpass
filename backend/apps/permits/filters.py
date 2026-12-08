from django.db.models import Q, Value
from django.db.models.functions import Concat
import django_filters
from .models import PermitApplication



class PermitApplicationFilter(django_filters.FilterSet):
    search = django_filters.CharFilter(method='filter_search')
    status = django_filters.CharFilter(method='filter_status')
    active_only = django_filters.BooleanFilter(method='filter_active_only')

    class Meta:
        model = PermitApplication
        fields = ['status', 'farmer']

    def filter_active_only(self, queryset, name, value):
        if not value:
            return queryset
        from apps.dashboard.services import active_permit_applications_qs
        return active_permit_applications_qs(queryset)

    def filter_status(self, queryset, name, value):
        statuses = [s.strip() for s in str(value).split(',') if s.strip()]
        if not statuses:
            return queryset
        if len(statuses) == 1:
            return queryset.filter(status=statuses[0])
        return queryset.filter(status__in=statuses)

    def filter_search(self, queryset, name, value):
        query = (value or "").strip()
        if not query:
            return queryset
        queryset = queryset.annotate(
            farmer_full_name=Concat("farmer__first_name", Value(" "), "farmer__last_name")
        )
        return queryset.filter(
            Q(application_id__icontains=query) |
            Q(destination__icontains=query) |
            Q(farmer__first_name__icontains=query) |
            Q(farmer__last_name__icontains=query) |
            Q(farmer_full_name__icontains=query) |
            Q(farmer__username__icontains=query)
        )
