from datetime import date, timedelta
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from apps.api.models import User
from django.core.cache import cache
from unittest.mock import patch
from rest_framework_simplejwt.tokens import RefreshToken

class UserOTPTests(APITestCase):
    def setUp(self):
        # Clear cache before each test to ensure isolation
        cache.clear()
        self.phone_no = "09123456789"
        self.normalized_phone = "+639123456789"

    @patch('requests.post')
    def test_otp_registration_happy_path(self, mock_sms_post):
        """Test the full happy path: Send OTP -> Verify OTP -> Register"""
        
        # 1. Send OTP
        mock_sms_post.return_value.status_code = 202
        send_url = reverse('user-send-otp')
        send_data = {'phone_no': self.phone_no}
        
        response = self.client.post(send_url, send_data)
        
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("OTP successfully sent", response.data['msg'])
        
        # Verify OTP is in cache (using normalized phone as key)
        cached_otp = cache.get(f"otp_{self.normalized_phone}")
        self.assertIsNotNone(cached_otp)
        
        # 2. Verify OTP
        verify_url = reverse('user-verify-otp')
        verify_data = {
            'phone_no': self.phone_no,
            'otp': cached_otp
        }
        
        response = self.client.post(verify_url, verify_data)
        
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['is_verified'])
        
        # Verify OTP is removed from cache after verification
        self.assertIsNone(cache.get(f"otp_{self.normalized_phone}"))
        
        # 3. Register User
        register_url = reverse('user-list') # ModelViewSet create is at root
        register_data = {
            'username': 'test_farmer',
            'email': 'test_farmer@example.com',
            'password': 'password123',
            'phone_no': self.phone_no,
            'first_name': 'Juan',
            'last_name': 'Dela Cruz'
        }
        
        response = self.client.post(register_url, register_data)
        
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(User.objects.filter(username='test_farmer').exists())
        
        user = User.objects.get(username='test_farmer')
        self.assertEqual(user.first_name, 'Juan')
        self.assertEqual(user.last_name, 'Dela Cruz')
        self.assertEqual(user.phone_no, self.phone_no)

    def test_verify_otp_invalid(self):
        """Test verification with incorrect OTP"""
        # Set a dummy OTP in cache
        cache.set(f"otp_{self.normalized_phone}", 123456, timeout=300)
        
        url = reverse('user-verify-otp')
        data = {
            'phone_no': self.phone_no,
            'otp': 999999 # Wrong OTP
        }
        
        response = self.client.post(url, data)
        
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data['error'], "Invalid verification code.")

    def test_verify_otp_expired(self):
        """Test verification with expired/missing OTP"""
        url = reverse('user-verify-otp')
        data = {
            'phone_no': self.phone_no,
            'otp': 123456
        }
        
        # No OTP in cache
        response = self.client.post(url, data)
        
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data['error'], "OTP has expired or hasn't been requested.")


class UserTokenRefreshTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='temp_user',
            password='password123',
            phone_no='09111111111'
        )
        self.refresh = RefreshToken.for_user(self.user)

    def test_refresh_token_valid_user(self):
        url = reverse('token_refresh')
        data = {'refresh': str(self.refresh)}
        response = self.client.post(url, data)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('access', response.data)

    def test_refresh_token_deleted_user(self):
        # Delete user to simulate a stale refresh token
        self.user.delete()
        
        url = reverse('token_refresh')
        data = {'refresh': str(self.refresh)}
        response = self.client.post(url, data)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertIn(response.data.get('code'), ['token_not_valid', 'not_authenticated'])

    def test_disabled_account_login_returns_specific_message(self):
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        url = reverse('token_obtain_pair')

        # Correct password on disabled account -> specific deactivated message
        res = self.client.post(url, {'username': 'temp_user', 'password': 'password123'})
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(res.data.get('code'), 'account_disabled')
        self.assertIn('deactivated', res.data.get('error', '').lower())

        # Wrong password on disabled account -> generic invalid credentials message
        res_wrong = self.client.post(url, {'username': 'temp_user', 'password': 'wrongpassword'})
        self.assertEqual(res_wrong.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(res_wrong.data.get('code'), 'not_authenticated')


from django.core.files.uploadedfile import SimpleUploadedFile
from apps.api.models import FarmerDocument
from apps.maps.models import Barangay


class KYCVerificationTests(APITestCase):
    def setUp(self):
        self.barangay = Barangay.objects.create(name="Balubal")
        self.farmer = User.objects.create_user(
            username="test_farmer_kyc",
            email="test_farmer_kyc@example.com",
            password="password123",
            role="Farmer",
            phone_no="09191234567",
            barangay=self.barangay,
            verification_status=User.VerificationStatus.UNVERIFIED,
        )
        self.agri = User.objects.create_user(
            username="test_agri_officer",
            email="test_agri_officer@example.com",
            password="password123",
            role="Agri",
            phone_no="09197654321",
        )

    def test_replace_only_one_document_clears_stale_metadata(self):
        from datetime import date
        for dtype in ['handlers_license', 'transport_carrier_reg']:
            FarmerDocument.objects.create(user=self.farmer, document_type=dtype,
                file=f'farmer_licenses/{dtype}.jpg', is_verified=True,
                license_number='OLD', expiration_date=date(2026, 1, 1),
                extracted_data={'license_number': 'OLD'}, ocr_status='PROCESSED')
        self.client.force_authenticate(user=self.farmer)
        response = self.client.post(reverse('user-documents'), {
            'handlers_license': SimpleUploadedFile('replacement.jpg', b'new', content_type='image/jpeg'),
        }, format='multipart')
        self.assertEqual(response.status_code, 200)
        replaced = self.farmer.farmer_documents.get(document_type='handlers_license')
        untouched = self.farmer.farmer_documents.get(document_type='transport_carrier_reg')
        self.assertFalse(replaced.is_verified)
        self.assertEqual(replaced.extracted_data, {})
        self.assertIsNone(replaced.license_number)
        self.assertIsNone(replaced.expiration_date)
        self.assertEqual(replaced.ocr_status, 'PENDING')
        self.assertTrue(untouched.is_verified)
        self.assertEqual(untouched.license_number, 'OLD')

    def test_stale_profile_ocr_job_does_not_process_replacement(self):
        from unittest.mock import patch
        from apps.ocr.tasks import extract_farmer_document_info
        doc = FarmerDocument.objects.create(user=self.farmer,
            document_type='handlers_license', file='farmer_licenses/new.jpg')
        with patch('apps.ocr.tasks._call_ocr_chain') as provider:
            extract_farmer_document_info.func(doc.pk, expected_file_name='farmer_licenses/old.jpg')
        provider.assert_not_called()
        doc.refresh_from_db()
        self.assertEqual(doc.ocr_status, 'PENDING')

    def test_new_farmer_is_unverified(self):
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.UNVERIFIED)

    def test_agri_cannot_verify_farmer_without_documents(self):
        self.farmer.verification_status = User.VerificationStatus.PENDING_REVIEW
        self.farmer.save(update_fields=["verification_status"])
        self.client.force_authenticate(user=self.agri)

        response = self.client.post(
            reverse("user-verify-documents", kwargs={"pk": self.farmer.pk}),
            {"action": "approve"},
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.farmer.refresh_from_db()
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.PENDING_REVIEW)

    def test_farmer_document_upload_sets_pending_review(self):
        self.client.force_authenticate(user=self.farmer)

        dummy_file = SimpleUploadedFile("license.jpg", b"fake image content", content_type="image/jpeg")
        dummy_file2 = SimpleUploadedFile("transport.jpg", b"fake transport content", content_type="image/jpeg")

        url = reverse("user-documents")
        data = {
            "handlers_license": dummy_file,
            "handlers_license_expiry": "2027-01-01",
            "transport_carrier_reg": dummy_file2,
            "transport_carrier_reg_expiry": "2027-02-01",
        }

        response = self.client.post(url, data, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.farmer.refresh_from_db()
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.PENDING_REVIEW)
        self.assertEqual(self.farmer.farmer_documents.count(), 2)

    def test_agri_can_verify_and_reject_documents(self):
        FarmerDocument.objects.create(
            user=self.farmer,
            document_type=FarmerDocument.DocumentType.HANDLERS_LICENSE,
            file=SimpleUploadedFile("h.jpg", b"h"),
            expiration_date=timezone.now().date() + timedelta(days=365),
        )
        FarmerDocument.objects.create(
            user=self.farmer,
            document_type=FarmerDocument.DocumentType.TRANSPORT_CARRIER_REG,
            file=SimpleUploadedFile("t.jpg", b"t"),
            expiration_date=timezone.now().date() + timedelta(days=365),
        )
        self.farmer.verification_status = User.VerificationStatus.PENDING_REVIEW
        self.farmer.save()

        # Farmer cannot verify own documents
        self.client.force_authenticate(user=self.farmer)
        verify_url = reverse("user-verify-documents", kwargs={"pk": self.farmer.pk})
        res = self.client.post(verify_url, {"action": "approve"})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # Agri officer can approve
        self.client.force_authenticate(user=self.agri)
        res = self.client.post(verify_url, {"action": "approve", "remarks": "All documents verified."})
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        self.farmer.refresh_from_db()
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.VERIFIED)
        self.assertEqual(self.farmer.verified_by, self.agri)
        self.assertTrue(all(d.is_verified for d in self.farmer.farmer_documents.all()))

        # Agri officer can reject if needed
        with patch("apps.sms.task.send_kyc_status_sms") as mock_kyc_sms:
            with self.captureOnCommitCallbacks(execute=True):
                res = self.client.post(verify_url, {"action": "reject", "remarks": "Trader pass expired."})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.farmer.refresh_from_db()
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.REJECTED)
        self.assertEqual(self.farmer.verification_remarks, "Trader pass expired.")
        mock_kyc_sms.enqueue.assert_called_once()
        args, _ = mock_kyc_sms.enqueue.call_args
        self.assertEqual(args[0], self.farmer.phone_no)
        self.assertEqual(args[1], "KYC_REJECTED")
        self.assertIn("Trader pass expired.", args[2])

    def test_farmer_kyc_upload_notifies_agri_staff(self):
        from apps.api.models import Notification
        self.client.force_authenticate(user=self.farmer)
        jpeg_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
        response = self.client.post(
            reverse("user-documents"),
            {
                "handlers_license": SimpleUploadedFile("license.jpg", jpeg_bytes, content_type="image/jpeg"),
                "handlers_license_expiry": "2027-01-01",
                "transport_carrier_reg": SimpleUploadedFile("transport.jpg", jpeg_bytes, content_type="image/jpeg"),
                "transport_carrier_reg_expiry": "2027-02-01",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.agri,
                section=Notification.Section.FARMERS,
                title="Farmer Verification Submitted",
            ).exists()
        )

    def test_invalid_kyc_upload_returns_400_instead_of_500(self):
        self.client.force_authenticate(user=self.farmer)
        response = self.client.post(
            reverse("user-documents"),
            {
                "handlers_license": SimpleUploadedFile("bad.jpg", b"not-a-jpeg", content_type="image/jpeg"),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_agri_can_toggle_farmer_is_active_but_farmer_cannot(self):
        detail_url = reverse("user-detail", kwargs={"pk": self.farmer.pk})

        self.client.force_authenticate(user=self.farmer)
        self.client.patch(detail_url, {"is_active": False}, format="json")
        self.farmer.refresh_from_db()
        self.assertTrue(self.farmer.is_active)

        self.client.force_authenticate(user=self.agri)
        res = self.client.patch(detail_url, {"is_active": False}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.farmer.refresh_from_db()
        self.assertFalse(self.farmer.is_active)

    def test_agri_can_approve_documents_with_document_updates(self):
        doc = FarmerDocument.objects.create(
            user=self.farmer,
            document_type=FarmerDocument.DocumentType.HANDLERS_LICENSE,
            file=SimpleUploadedFile("h.jpg", b"h"),
            expiration_date=timezone.now().date() + timedelta(days=365),
        )
        FarmerDocument.objects.create(
            user=self.farmer,
            document_type=FarmerDocument.DocumentType.TRANSPORT_CARRIER_REG,
            file=SimpleUploadedFile("t.jpg", b"t"),
            expiration_date=timezone.now().date() + timedelta(days=365),
        )
        self.farmer.verification_status = User.VerificationStatus.PENDING_REVIEW
        self.farmer.save()

        self.client.force_authenticate(user=self.agri)
        verify_url = reverse("user-verify-documents", kwargs={"pk": self.farmer.pk})
        payload = {
            "action": "approve",
            "remarks": "Verified with updated expiration date and license no.",
            "document_updates": {
                "handlers_license": {
                    "license_number": "BAI-2026-999",
                    "expiration_date": "2027-12-31"
                }
            }
        }
        res = self.client.post(verify_url, payload, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        self.farmer.refresh_from_db()
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.VERIFIED)

        doc.refresh_from_db()
        self.assertEqual(doc.license_number, "BAI-2026-999")
        self.assertEqual(str(doc.expiration_date), "2027-12-31")

    def test_stored_verified_without_documents_reports_unverified(self):
        self.farmer.verification_status = User.VerificationStatus.VERIFIED
        self.farmer.save(update_fields=["verification_status"])
        self.client.force_authenticate(user=self.farmer)

        response = self.client.get(reverse("user-documents"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["verification_status"], "UNVERIFIED")
        self.assertEqual(response.data["stored_verification_status"], "VERIFIED")
        self.assertEqual(
            response.data["verification_issues"]["handlers_license"],
            ["Missing document"],
        )

        me_response = self.client.get(reverse("user-me"))
        self.assertEqual(me_response.status_code, status.HTTP_200_OK)
        self.assertEqual(me_response.data["verification_status"], "UNVERIFIED")
        self.assertEqual(me_response.data["stored_verification_status"], "VERIFIED")

    def test_complete_mao_verified_documents_report_verified(self):
        from datetime import timedelta
        from django.utils import timezone
        from apps.api.serializers import CustomTokenObtainSerializer

        future = timezone.now().date() + timedelta(days=365)
        for dtype in ["handlers_license", "transport_carrier_reg"]:
            FarmerDocument.objects.create(
                user=self.farmer,
                document_type=dtype,
                file=f"farmer_licenses/{dtype}.jpg",
                is_verified=True,
                expiration_date=future,
            )
        self.farmer.verification_status = User.VerificationStatus.VERIFIED
        self.farmer.save(update_fields=["verification_status"])
        self.client.force_authenticate(user=self.farmer)

        response = self.client.get(reverse("user-documents"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["verification_status"], "VERIFIED")
        self.assertTrue(all(not issues for issues in response.data["verification_issues"].values()))

        token = CustomTokenObtainSerializer.get_token(self.farmer)
        self.assertEqual(token.access_token["verification_status"], "VERIFIED")

    def test_expired_document_blocks_verified_status(self):
        from datetime import timedelta
        from django.utils import timezone

        future = timezone.now().date() + timedelta(days=365)
        FarmerDocument.objects.create(
            user=self.farmer,
            document_type="handlers_license",
            file="farmer_licenses/handlers_license.jpg",
            is_verified=True,
            expiration_date=timezone.now().date() - timedelta(days=1),
        )
        FarmerDocument.objects.create(
            user=self.farmer,
            document_type="transport_carrier_reg",
            file="farmer_licenses/transport_carrier_reg.jpg",
            is_verified=True,
            expiration_date=future,
        )
        self.farmer.verification_status = User.VerificationStatus.VERIFIED
        self.farmer.save(update_fields=["verification_status"])
        self.client.force_authenticate(user=self.farmer)

        response = self.client.get(reverse("user-documents"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["verification_status"], "UNVERIFIED")
        self.assertIn("Expired", response.data["verification_issues"]["handlers_license"])

    def test_role_change_to_farmer_resets_kyc(self):
        from django.utils import timezone

        admin = User.objects.create_user(
            username="role_change_admin",
            password="password123",
            email="role_change_admin@example.com",
            role="Admin",
            verification_status=User.VerificationStatus.VERIFIED,
        )
        admin.verified_at = timezone.now()
        admin.verified_by = self.agri
        admin.save(update_fields=["verified_at", "verified_by"])
        self.client.force_authenticate(user=admin)

        response = self.client.patch(
            reverse("user-detail", kwargs={"pk": admin.pk}),
            {"role": "Farmer"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        admin.refresh_from_db()
        self.assertEqual(admin.role, "Farmer")
        self.assertEqual(admin.verification_status, User.VerificationStatus.UNVERIFIED)
        self.assertIsNone(admin.verified_at)
        self.assertIsNone(admin.verified_by)


class KYCLifecycleLockdownTests(APITestCase):
    def setUp(self):
        self.farmer = User.objects.create_user(
            username="lock_farmer",
            email="lock_farmer@example.com",
            password="password123",
            role="Farmer",
            phone_no="09191234001",
            verification_status=User.VerificationStatus.UNVERIFIED,
        )
        self.agri = User.objects.create_user(
            username="lock_agri",
            email="lock_agri@example.com",
            password="password123",
            role="Agri",
            phone_no="09197654001",
        )

    def test_public_registration_ignores_client_kyc_and_active_flags(self):
        url = reverse("user-list")
        payload = {
            "username": "sneaky_farmer",
            "email": "sneaky_farmer@example.com",
            "password": "password123",
            "phone_no": "09191234002",
            "first_name": "Sneaky",
            "last_name": "Farmer",
            "role": "Farmer",
            "verification_status": User.VerificationStatus.VERIFIED,
            "is_active": False,
            "verification_remarks": "I am legit",
        }

        response = self.client.post(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        user = User.objects.get(username="sneaky_farmer")
        self.assertEqual(user.role, "Farmer")
        self.assertEqual(user.verification_status, User.VerificationStatus.UNVERIFIED)
        self.assertTrue(user.is_active)
        self.assertEqual(user.verification_remarks, "")

    def test_farmer_patch_cannot_flip_own_kyc_or_active(self):
        self.client.force_authenticate(user=self.farmer)
        url = reverse("user-detail", kwargs={"pk": self.farmer.pk})

        response = self.client.patch(
            url,
            {"verification_status": User.VerificationStatus.VERIFIED, "is_active": False},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.farmer.refresh_from_db()
        self.assertEqual(self.farmer.verification_status, User.VerificationStatus.UNVERIFIED)
        self.assertTrue(self.farmer.is_active)

    def test_agri_created_barangay_official_is_verified(self):
        self.client.force_authenticate(user=self.agri)
        url = reverse("user-list")
        payload = {
            "username": "brgy_captain",
            "email": "brgy_captain@example.com",
            "password": "password123",
            "phone_no": "09191234003",
            "first_name": "Barangay",
            "last_name": "Captain",
            "role": "Barangay",
            "verification_status": User.VerificationStatus.UNVERIFIED,
        }

        response = self.client.post(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        user = User.objects.get(username="brgy_captain")
        self.assertEqual(user.role, "Barangay")
        self.assertEqual(user.verification_status, User.VerificationStatus.VERIFIED)


class ProfilePatchPreservesPrivilegeTests(APITestCase):
    """A profile save must never overwrite role / KYC state."""

    def test_barangay_profile_patch_preserves_role(self):
        user = User.objects.create_user(
            username="brgy_prof",
            password="password123",
            role="Barangay",
            phone_no="09191234004",
            verification_status=User.VerificationStatus.VERIFIED,
        )
        self.client.force_authenticate(user=user)
        url = reverse("user-detail", kwargs={"pk": user.pk})

        response = self.client.patch(url, {"first_name": "New"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        user.refresh_from_db()
        self.assertEqual(user.role, "Barangay")
        self.assertEqual(user.verification_status, User.VerificationStatus.VERIFIED)

    def test_profile_patch_updates_email(self):
        user = User.objects.create_user(
            username="email_profile",
            email="current.email@example.com",
            password="password123",
            role="Farmer",
        )
        self.client.force_authenticate(user=user)

        response = self.client.patch(
            reverse("user-detail", kwargs={"pk": user.pk}),
            {"email": "Updated.Email@example.com"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        self.assertEqual(user.email, "updated.email@example.com")

    def test_verified_farmer_profile_patch_preserves_kyc(self):
        user = User.objects.create_user(
            username="farmer_prof",
            password="password123",
            role="Farmer",
            phone_no="09191234005",
            verification_status=User.VerificationStatus.VERIFIED,
        )
        self.client.force_authenticate(user=user)
        url = reverse("user-detail", kwargs={"pk": user.pk})

        response = self.client.patch(url, {"phone_no": "09191234006"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        user.refresh_from_db()
        self.assertEqual(user.role, "Farmer")
        self.assertEqual(user.verification_status, User.VerificationStatus.VERIFIED)

    def test_public_registration_still_forces_farmer(self):
        url = reverse("user-list")
        payload = {
            "username": "pretend_barangay",
            "email": "pretend_barangay@example.com",
            "password": "password123",
            "phone_no": "09191234007",
            "first_name": "Pretend",
            "last_name": "Barangay",
            "role": "Barangay",
        }

        response = self.client.post(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        user = User.objects.get(username="pretend_barangay")
        self.assertEqual(user.role, "Farmer")
        self.assertEqual(user.verification_status, User.VerificationStatus.UNVERIFIED)
