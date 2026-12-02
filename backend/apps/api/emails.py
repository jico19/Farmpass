import requests
from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string


def send_branded_email(*, subject, text_body, recipient, template_name, context):
    """Send a branded HTML+text email via Resend HTTPS API when configured, or Django mail backend."""
    html_body = render_to_string(template_name, context)
    resend_key = getattr(settings, "RESEND_API_KEY", "")

    if resend_key and settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend":
        response = requests.post(
            getattr(settings, "RESEND_API_URL", "https://api.resend.com/emails"),
            headers={
                "Authorization": f"Bearer {resend_key}",
                "Content-Type": "application/json",
            },
            json={
                "from": settings.DEFAULT_FROM_EMAIL,
                "to": [recipient],
                "subject": subject,
                "html": html_body,
                "text": text_body,
            },
            timeout=getattr(settings, "EMAIL_TIMEOUT", 10),
        )
        response.raise_for_status()
        return

    message = EmailMultiAlternatives(
        subject,
        text_body,
        settings.DEFAULT_FROM_EMAIL,
        [recipient],
    )
    message.attach_alternative(html_body, "text/html")
    message.send()
