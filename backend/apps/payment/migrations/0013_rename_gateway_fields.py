from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("payment", "0012_fail_stale_paymongo_pending"),
    ]

    operations = [
        migrations.RenameField(
            model_name="paymenthistory",
            old_name="paymongo_payment_id",
            new_name="gateway_payment_id",
        ),
        migrations.RenameField(
            model_name="paymenthistory",
            old_name="paymongo_session_id",
            new_name="gateway_session_id",
        ),
        migrations.RenameField(
            model_name="paymenthistory",
            old_name="paymongo_payment_intent_id",
            new_name="gateway_request_id",
        ),
    ]
