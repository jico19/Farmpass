import io
from datetime import timedelta

import pytest
from PIL import Image
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from apps.api.models import FarmerDocument
from apps.maps.models import Barangay
from apps.permits.models import PermitApplication, TransportOrigin

User = get_user_model()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def farmer_user(db):
    user = User.objects.create_user(
        username='source_farmer_owner',
        email='source_farmer_owner@example.com',
        password='password',
        role='Farmer',
        phone_no='09111111111',
        verification_status='VERIFIED',
    )
    for document_type in (
        FarmerDocument.DocumentType.HANDLERS_LICENSE,
        FarmerDocument.DocumentType.TRANSPORT_CARRIER_REG,
    ):
        FarmerDocument.objects.create(
            user=user,
            document_type=document_type,
            file=f"farmer_licenses/{document_type}.jpg",
            is_verified=True,
            expiration_date=timezone.now().date() + timedelta(days=365),
        )
    return user


@pytest.fixture
def barangay(db):
    return Barangay.objects.create(name='Source Barangay')


@pytest.fixture
def dummy_image():
    file = io.BytesIO()
    Image.new('RGBA', size=(100, 100), color=(155, 0, 0)).save(file, 'png')
    file.name = 'test.png'
    file.seek(0)
    return SimpleUploadedFile(file.name, file.read(), content_type='image/png')


def payload(barangay, name='Mang Tomas', phone='09123456789'):
    return {
        'destination': 'Lucena',
        'transport_date': (timezone.now().date() + timedelta(days=2)).strftime('%Y-%m-%d'),
        'purpose': 'Slaughter',
        'origins[0][barangay]': barangay.id,
        'origins[0][number_of_pigs]': 5,
        'origins[0][source_farmer_name]': name,
        'origins[0][source_phone_no]': phone,
    }


def files(dummy_image):
    dummy_image.seek(0)
    content = dummy_image.read()

    def fresh():
        return SimpleUploadedFile(dummy_image.name, content, content_type='image/png')

    return {key: fresh() for key in (
        'handlers_license', 'transport_carrier_reg', 'origin_0_cis', 'origin_0_endorsement_cert'
    )}


@pytest.mark.django_db
class TestSourceFarmerRequired:
    def test_create_rejects_blank_owner_name_and_mobile(self, api_client, farmer_user, barangay):
        api_client.force_authenticate(user=farmer_user)
        response = api_client.post(
            reverse('permitapplication-list'),
            payload(barangay, name='', phone=''),
            format='multipart',
        )
        assert response.status_code == 400
        assert 'source_farmer_name' in response.data['error']
        assert 'source_phone_no' in response.data['error']

    def test_create_rejects_invalid_mobile_format(self, api_client, farmer_user, barangay):
        api_client.force_authenticate(user=farmer_user)
        response = api_client.post(
            reverse('permitapplication-list'),
            payload(barangay, phone='12345'),
            format='multipart',
        )
        assert response.status_code == 400
        assert 'source_phone_no' in response.data['error']

    def test_create_normalizes_plus63_number(self, api_client, farmer_user, barangay, dummy_image):
        api_client.force_authenticate(user=farmer_user)
        response = api_client.post(
            reverse('permitapplication-list'),
            {**payload(barangay, phone='+639123456789'), **files(dummy_image)},
            format='multipart',
        )
        assert response.status_code == 201
        origin = TransportOrigin.objects.get(application_id=response.data['id'])
        assert origin.source_farmer_name == 'Mang Tomas'
        assert origin.source_phone_no == '09123456789'

    def test_resubmit_rejects_blank_owner_fields(self, api_client, farmer_user, barangay):
        application = PermitApplication.objects.create(
            farmer=farmer_user,
            destination='Lucena',
            transport_date=timezone.now().date() + timedelta(days=2),
            purpose='Slaughter',
            status=PermitApplication.Status.OPV_REJECTED,
        )
        origin = TransportOrigin.objects.create(application=application, barangay=barangay, fattener=5)
        api_client.force_authenticate(user=farmer_user)
        response = api_client.post(
            reverse('permitapplication-resubmit', kwargs={'pk': application.pk}),
            {**payload(barangay, name='', phone=''), 'origins[0][id]': origin.pk},
            format='multipart',
        )
        assert response.status_code == 400
        assert 'source_farmer_name' in response.data['error']

    def test_resubmit_persists_owner_fields(self, api_client, farmer_user, barangay):
        application = PermitApplication.objects.create(
            farmer=farmer_user,
            destination='Lucena',
            transport_date=timezone.now().date() + timedelta(days=2),
            purpose='Slaughter',
            status=PermitApplication.Status.OPV_REJECTED,
        )
        origin = TransportOrigin.objects.create(application=application, barangay=barangay, fattener=5)
        api_client.force_authenticate(user=farmer_user)
        response = api_client.post(
            reverse('permitapplication-resubmit', kwargs={'pk': application.pk}),
            {**payload(barangay, name='Ka Berting', phone='+639177777777'), 'origins[0][id]': origin.pk},
            format='multipart',
        )
        assert response.status_code == 200
        origin.refresh_from_db()
        assert origin.source_farmer_name == 'Ka Berting'
        assert origin.source_phone_no == '09177777777'
