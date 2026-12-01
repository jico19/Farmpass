from django.db import migrations
from django.db.models import Q


def fail_stale_pending(apps, schema_editor):
    PaymentHistory = apps.get_model("payment", "PaymentHistory")
    PaymentHistory.objects.filter(status="PENDING").filter(
        Q(paymongo_session_id__startswith="cs_")
        | Q(paymongo_payment_intent_id__startswith="pi_")
    ).update(status="FAILED")


class Migration(migrations.Migration):
    dependencies = [
        ("payment", "0011_alter_paymenthistory_method_and_more"),
    ]

    operations = [
        migrations.RunPython(fail_stale_pending, migrations.RunPython.noop),
    ]
