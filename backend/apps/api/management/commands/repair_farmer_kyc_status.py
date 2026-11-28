from django.core.management.base import BaseCommand

from apps.api.models import User
from apps.api.services import KYC_INCOMPLETE_REMARKS, get_farmer_kyc_state


class Command(BaseCommand):
    help = "Reset stale VERIFIED Farmer accounts that lack current MAO verified documents."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Write corrections. Without this flag the command only reports what would change.",
        )

    def handle(self, *args, **options):
        users = list(
            User.objects.filter(
                role="Farmer",
                verification_status=User.VerificationStatus.VERIFIED,
            ).prefetch_related("farmer_documents")
        )

        stale_users = []
        for user in users:
            state = get_farmer_kyc_state(user)
            if state["is_fully_verified"]:
                continue

            stale_users.append(user)
            issues = "; ".join(
                f"{document_type}: {', '.join(messages)}"
                for document_type, messages in state["issues"].items()
                if messages
            )
            self.stdout.write(f"{user.username}: {issues}")

        if not stale_users:
            self.stdout.write(self.style.SUCCESS("No stale Farmer verification records found."))
            return

        if not options["apply"]:
            self.stdout.write(
                self.style.WARNING(
                    f"Dry run only. {len(stale_users)} account(s) would be reset. Pass --apply to write changes."
                )
            )
            return

        User.objects.filter(pk__in=[user.pk for user in stale_users]).update(
            verification_status=User.VerificationStatus.UNVERIFIED,
            verification_remarks=KYC_INCOMPLETE_REMARKS,
            verified_at=None,
            verified_by=None,
        )
        self.stdout.write(
            self.style.SUCCESS(f"Reset {len(stale_users)} stale Farmer verification record(s).")
        )
