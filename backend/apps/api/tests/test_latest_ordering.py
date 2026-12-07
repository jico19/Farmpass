from datetime import timedelta

from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.api.models import User
from apps.maps.models import Barangay
from apps.permits.models import IssuedPermit, PermitApplication


class LatestFirstOrderingTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="order_admin",
            email="order_admin@example.com",
            password="password123",
            role="Admin",
        )
        self.client.force_authenticate(user=self.admin)

    def test_farmer_list_is_newest_first(self):
        usernames = ["old_farmer", "mid_farmer", "new_farmer"]
        for index, username in enumerate(usernames):
            farmer = User.objects.create_user(
                username=username,
                email=f"{username}@example.com",
                password="password123",
                role="Farmer",
            )
            User.objects.filter(pk=farmer.pk).update(
                date_joined=timezone.now() - timedelta(days=10 - index)
            )

        response = self.client.get(reverse("user-list"), {"role": "Farmer"})

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [user["username"] for user in response.data["results"]],
            list(reversed(usernames)),
        )

    def test_farmer_list_prioritizes_pending_review_at_top(self):
        older_pending = User.objects.create_user(
            username="older_pending_farmer",
            email="older_pending@example.com",
            password="password123",
            role="Farmer",
            verification_status=User.VerificationStatus.PENDING_REVIEW,
        )
        User.objects.filter(pk=older_pending.pk).update(
            date_joined=timezone.now() - timedelta(days=30)
        )
        newer_unverified = User.objects.create_user(
            username="newer_unverified_farmer",
            email="newer_unverified@example.com",
            password="password123",
            role="Farmer",
            verification_status=User.VerificationStatus.UNVERIFIED,
        )
        User.objects.filter(pk=newer_unverified.pk).update(
            date_joined=timezone.now()
        )

        response = self.client.get(reverse("user-list"), {"role": "Farmer"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        usernames = [user["username"] for user in response.data["results"]]
        self.assertEqual(usernames[0], "older_pending_farmer")
        self.assertEqual(usernames[1], "newer_unverified_farmer")

    def test_issued_permits_same_day_are_newest_first(self):
        farmer = User.objects.create_user(
            username="order_farmer",
            email="order_farmer@example.com",
            password="password123",
            role="Farmer",
        )
        permits = []
        for index in range(2):
            application = PermitApplication.objects.create(
                farmer=farmer,
                destination=f"Destination {index}",
                transport_date=timezone.now().date(),
            )
            permits.append(
                IssuedPermit.objects.create(
                    permit_number=f"P{index:012d}",
                    application=application,
                    qr_token=f"order-token-{index}",
                    valid_until=timezone.now().date() + timedelta(days=3),
                )
            )

        response = self.client.get(reverse("issuedpermit-list"))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [permit["id"] for permit in response.data["results"]],
            [permits[1].id, permits[0].id],
        )

    def test_barangays_keep_alphabetical_order(self):
        for name in ["Zaragoza", "Alitagtag"]:
            Barangay.objects.create(name=name)

        response = self.client.get(reverse("barangay-list"))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [barangay["name"] for barangay in response.data],
            ["Alitagtag", "Zaragoza"],
        )
