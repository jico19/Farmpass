from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from apps.api.models import User, Notification

class NotificationFilterTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='test_user',
            password='password123',
            role='farmer'
        )
        self.client.force_authenticate(user=self.user)
        
        # Create unread notifications
        Notification.objects.create(
            recipient=self.user,
            type=Notification.Type.INFO,
            title='Unread 1',
            message='Unread message 1',
            is_read=False
        )
        Notification.objects.create(
            recipient=self.user,
            type=Notification.Type.INFO,
            title='Unread 2',
            message='Unread message 2',
            is_read=False
        )
        
        # Create read notifications
        Notification.objects.create(
            recipient=self.user,
            type=Notification.Type.INFO,
            title='Read 1',
            message='Read message 1',
            is_read=True
        )

    def test_filter_unread_notifications(self):
        """Test filtering unread notifications (reproduce missing server-side filter)"""
        url = reverse('notification-list')
        response = self.client.get(url, {'is_read': 'false'})
        
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # If filtering works, count should be 2. 
        # If it fails (current state), it returns all 3.
        results = response.data.get('results', [])
        # We check count instead of results length if pagination is used correctly
        # But for reproduction, we expect it to fail if it returns all 3.
        self.assertEqual(len(results), 2, "Should only return 2 unread notifications")
        for notif in results:
            self.assertFalse(notif['is_read'])

    def test_filter_read_notifications(self):
        """Test filtering read notifications"""
        url = reverse('notification-list')
        response = self.client.get(url, {'is_read': 'true'})
        
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.data.get('results', [])
        self.assertEqual(len(results), 1, "Should only return 1 read notification")
        for notif in results:
            self.assertTrue(notif['is_read'])

    def test_section_counts(self):
        """Test section unread counts grouped by section"""
        Notification.objects.create(
            recipient=self.user,
            type=Notification.Type.WARNING,
            section=Notification.Section.PAYMENTS,
            title='Payment Warning',
            message='Pay soon',
            is_read=False
        )
        url = reverse('notification-section-counts')
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Unread 1 & Unread 2 defaulted to applications (count 2), plus 1 payments
        self.assertEqual(response.data.get('applications'), 2)
        self.assertEqual(response.data.get('payments'), 1)

    def test_mark_section_read(self):
        """Test marking a specific section's unread notifications as read"""
        url = reverse('notification-mark-section-read')
        response = self.client.post(url, {'section': 'applications'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Now applications unread count should be 0
        url_counts = reverse('notification-section-counts')
        counts_res = self.client.get(url_counts)
        self.assertNotIn('applications', counts_res.data)

    def test_mark_section_read_rejects_invalid_section(self):
        url = reverse('notification-mark-section-read')
        response = self.client.post(url, {'section': 'nonexistent'})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_notification_create_and_delete_disallowed(self):
        list_url = reverse('notification-list')
        create_res = self.client.post(list_url, {
            'type': Notification.Type.INFO,
            'title': 'Injected',
            'message': 'Should fail',
        })
        self.assertEqual(create_res.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

        notif = Notification.objects.filter(recipient=self.user).first()
        detail_url = reverse('notification-detail', kwargs={'pk': notif.pk})
        delete_res = self.client.delete(detail_url)
        self.assertEqual(delete_res.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)

    def test_notification_patch_only_updates_is_read(self):
        notif = Notification.objects.filter(recipient=self.user, is_read=False).first()
        original_title = notif.title
        original_message = notif.message
        detail_url = reverse('notification-detail', kwargs={'pk': notif.pk})

        res = self.client.patch(detail_url, {
            'is_read': True,
            'title': 'Tampered Title',
            'message': 'Tampered Message',
        })
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        notif.refresh_from_db()
        self.assertTrue(notif.is_read)
        self.assertEqual(notif.title, original_title)
        self.assertEqual(notif.message, original_message)

    def test_mark_all_read_requires_post(self):
        url = reverse('notification-mark-all-read')
        self.assertEqual(self.client.get(url).status_code, status.HTTP_405_METHOD_NOT_ALLOWED)
        self.assertEqual(self.client.post(url).status_code, status.HTTP_200_OK)
        self.assertEqual(
            Notification.objects.filter(recipient=self.user, is_read=False).count(),
            0,
        )
