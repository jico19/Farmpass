"""
Seed Realistic Operations Script for Sariaya Hog Transport & Permit Management System
=======================================================================================
Generates rich, highly realistic end-to-end operational data for demonstration, presentation,
and testing purposes across all system user roles and workflow stages.

Usage:
    python manage.py runscript seed_realistic_operations
    python manage.py runscript seed_realistic_operations --script-args mode=apply accounts-only
"""

import hashlib
import io
import os
import random
import re
import unicodedata
import uuid
import datetime
from datetime import timedelta
from decimal import Decimal
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone
from django.db import connection, transaction
from django.conf import settings

from apps.api.models import User, Notification, AuditTrail, FarmerDocument, PrivacyConsentLog
from apps.maps.models import Barangay, HogSurvey
from apps.permits.models import (
    PermitApplication, TransportOrigin, SubmittedDocument,
    PermitApplicationDocument, OPVValidation, OCRValidationResult,
    IssuedPermit, MunicipalConfig
)
from apps.payment.models import PaymentHistory
from apps.inspector.models import InspectorLogs
from apps.sms.models import SMSLog
from apps.dashboard.models import CachedInsight

COMPLETION_MARKER = "[FARMPASS_REALISTIC_OPERATIONS_SEEDED_V1]"
MIN_APPLICATIONS = 100
MAX_APPLICATIONS = 500
DEFAULT_APPLICATIONS = 300

OPV_REJECTION_REMARKS = [
    ("Disapproved: Incomplete or invalid supporting documents (missing barangay clearance / license pass).", 0.35),
    ("Disapproved: Expired clearance date outside the prescribed 14-day schedule window.", 0.25),
    ("Disapproved: Missing wet signature from attending veterinarian and certifying officer.", 0.18),
    ("Disapproved: Declared swine head count discrepancy between manifest and origin pig count.", 0.12),
    ("Disapproved: Origin barangay route currently under temporary quarantine movement restriction.", 0.10),
]

# Diurnal hauling weights across hours 00..23 (peaks 04:00-08:00 and 14:00-17:00)
INSPECTOR_HOUR_WEIGHTS = [
    1, 1, 2, 4, 12, 18, 22, 16, 10, 5, 3, 2,
    2, 4, 8, 10, 9, 6, 3, 2, 2, 1, 1, 1,
]


# ---------------------------------------------------------------------------
# Realistic Sariaya & Regional Metadata
# ---------------------------------------------------------------------------

SAMPLE_VEHICLES = [
    {"type": "Isuzu Elf Dropside Livestock Carrier", "plate": "DAE-4819"},
    {"type": "Mitsubishi Fuso Canter Closed Van", "plate": "NAY-3912"},
    {"type": "Hino 300 Series Livestock Transport", "plate": "WOT-8123"},
    {"type": "Isuzu Forward 6-Wheeler Hauler", "plate": "CAL-9041"},
    {"type": "Foton Tornado Swine Carrier", "plate": "NCA-2754"},
    {"type": "Hyundai Mighty Double Cab Dropside", "plate": "DBD-6628"},
    {"type": "Isuzu Giga Heavy Swine Hauler", "plate": "TAZ-1934"},
    {"type": "Mitsubishi Canter Custom Aluminum Cage", "plate": "EAA-5281"},
]

DESTINATION_CATALOG = [
    # Intra-Sariaya (local) destinations (~28% combined weight)
    {
        "name": "Sariaya Municipal Public Market & Abattoir, Poblacion, Sariaya, Quezon",
        "route_direction": "local",
        "purpose": "For local municipal slaughter and daily meat stall distribution within Sariaya.",
        "checkpoint": "Bucal Checkpoint",
        "checkpoint_coords": {"lat": 13.9893, "long": 121.5231},
        "weight": 14,
    },
    {
        "name": "Sariaya Commercial Meat Depot, Lutucan, Sariaya, Quezon",
        "route_direction": "local",
        "purpose": "Intra-municipal dressed pork supply for Sariaya commercial meat shops.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 8,
    },
    {
        "name": "Sariaya Breeder & Repopulation Hub, Concepcion, Sariaya, Quezon",
        "route_direction": "local",
        "purpose": "Local breeding stock transfer and farm repopulation within Sariaya.",
        "checkpoint": "Castañas Checkpoint",
        "checkpoint_coords": {"lat": 13.9328, "long": 121.5287},
        "weight": 6,
    },
    # Inter-municipal / external destinations (~72% combined weight)
    {
        "name": "Lucena City Public Slaughterhouse, Lucena City, Quezon",
        "route_direction": "east",
        "purpose": "For immediate commercial slaughter and distribution to Lucena Central Market.",
        "checkpoint": "Castañas Checkpoint",
        "checkpoint_coords": {"lat": 13.9328, "long": 121.5287},
        "weight": 14,
    },
    {
        "name": "Batangas International Port (Inter-Island Shipping to Visayas), Batangas City",
        "route_direction": "southwest",
        "purpose": "For maritime transport and livestock trade delivery to Panay & Negros meat dealers.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 7,
    },
    {
        "name": "San Jose Livestock & Meat Processing Center, Lipa City, Batangas",
        "route_direction": "west",
        "purpose": "For commercial slaughter, meat cutting, and dressed pork supply to CALABARZON supermarkets.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 9,
    },
    {
        "name": "Tondo Central Slaughterhouse & Meat Depot, Vitas, Tondo, Manila",
        "route_direction": "northwest",
        "purpose": "Wholesale delivery for direct auction and supply to Divisoria & Pritil wet markets.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 10,
    },
    {
        "name": "Calamba Livestock Distribution Hub & Growing Facility, Calamba, Laguna",
        "route_direction": "northwest",
        "purpose": "For grower swine restocking and contracted fattening facility transfer.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 6,
    },
    {
        "name": "Dasmariñas Commercial Livestock Market, Dasmariñas, Cavite",
        "route_direction": "northwest",
        "purpose": "Live swine delivery for retail butchers and local institutional buyers.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 5,
    },
    {
        "name": "Tayabas City Public Abattoir, Tayabas, Quezon",
        "route_direction": "northeast",
        "purpose": "Local meat distribution to Tayabas Public Market and institutional meat shops.",
        "checkpoint": "Bucal Checkpoint",
        "checkpoint_coords": {"lat": 13.9893, "long": 121.5231},
        "weight": 8,
    },
    {
        "name": "San Fernando Wholesale Food Terminal, City of San Fernando, Pampanga",
        "route_direction": "north",
        "purpose": "Inter-regional live hog transfer for North Luzon meat processing contracts.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 4,
    },
    {
        "name": "Pasay City Public Abattoir & Cold Storage, Pasay City, Metro Manila",
        "route_direction": "northwest",
        "purpose": "For slaughter and daily carcass deliveries to Pasay and Parañaque commercial outlets.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 5,
    },
    {
        "name": "Candelaria Livestock Trading Post, Candelaria, Quezon",
        "route_direction": "west",
        "purpose": "Live hog trade and consignment to registered regional swine traders.",
        "checkpoint": "Lutucan Checkpoint",
        "checkpoint_coords": {"lat": 13.9654, "long": 121.5103},
        "weight": 4,
    },
]


# ---------------------------------------------------------------------------
# Dummy Physical File Helper
# ---------------------------------------------------------------------------

_SEED_SAMPLE_FILES = {}


def _sample_file_bytes(file_type: str = "png") -> bytes:
    if file_type == "pdf":
        return (
            b"%PDF-1.4\n"
            b"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
            b"2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n"
            b"3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\n"
            b"xref\n0 4\n0000000000 65535 f\n0000000010 00000 n\n0000000053 00000 n\n0000000102 00000 n\n"
            b"trailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF\n"
        )
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (120, 80), color=(245, 245, 244)).save(buf, format="PNG")
    return buf.getvalue()


def get_shared_sample_media(folder: str, file_type: str = "png") -> tuple[str, str]:
    """
    Upload one shared sample file per (folder, file_type) through Django's
    default_storage (Cloudinary in prod, MEDIA_ROOT in dev) and cache its
    stored name and SHA-256 hex digest for reuse across seeded records.
    """
    key = (folder, file_type)
    if key in _SEED_SAMPLE_FILES:
        return _SEED_SAMPLE_FILES[key]

    content = _sample_file_bytes(file_type)
    digest = hashlib.sha256(content).hexdigest()
    ext = "pdf" if file_type == "pdf" else "png"
    target_path = f"{folder.strip('/')}/seed_sample.{ext}"

    if default_storage.exists(target_path):
        stored_name = target_path
    else:
        stored_name = default_storage.save(target_path, ContentFile(content))

    _SEED_SAMPLE_FILES[key] = (stored_name, digest)
    return stored_name, digest


def ensure_sample_media_file(relative_path: str, file_type: str = "pdf") -> str:
    """
    Creates a valid minimal placeholder file via Django's default_storage if it
    does not already exist, preventing FileNotFoundError and 404 errors when testing.
    """
    if default_storage.exists(relative_path):
        return relative_path
    return default_storage.save(relative_path, ContentFile(_sample_file_bytes(file_type)))


# ---------------------------------------------------------------------------
# Main Seeding Routine
# ---------------------------------------------------------------------------

@transaction.atomic
def run(*args, total_applications: int = DEFAULT_APPLICATIONS, months: int = 12, clean: bool = False,
        mode="apply", as_of=None, seed=42):
    _SEED_SAMPLE_FILES.clear()
    import argparse
    from apps.maps.census import quarter_end, quarter_of
    from apps.maps.survey_generation import generate_history, reference_date, script_arguments
    from apps.maps.survey_import import preview, apply_records
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["preview", "apply"], default=mode)
    parser.add_argument("--replace", action="store_true", default=clean)
    parser.add_argument("--as-of", default=as_of)
    parser.add_argument("--seed", type=int, default=seed)
    parser.add_argument("--applications", type=int, default=total_applications)
    parser.add_argument("--accounts-only", action="store_true")
    normalized_args = []
    for arg in script_arguments(args):
        if arg == "accounts-only":
            normalized_args.append("--accounts-only")
        elif arg.startswith("applications="):
            normalized_args.append(f"--{arg}")
        else:
            normalized_args.append(arg)
    options = parser.parse_args(normalized_args)
    if options.accounts_only and options.replace:
        raise ValueError("accounts-only cannot be combined with replace.")
    if not options.accounts_only and not (MIN_APPLICATIONS <= options.applications <= MAX_APPLICATIONS):
        raise ValueError(
            f"total_applications must be between {MIN_APPLICATIONS} and {MAX_APPLICATIONS} "
            f"(got {options.applications})."
        )
    total_applications = options.applications
    random.seed(options.seed)
    if options.mode == "apply":
        if not settings.DEBUG and os.environ.get("FARMPASS_SEED_ENABLED", "").lower() != "true":
            raise RuntimeError("Seed script execution is strictly forbidden in production (DEBUG=False).")
        if not settings.DEBUG and options.replace:
            raise RuntimeError("Replacing existing data is forbidden in production.")
        # One transaction-wide lock prevents simultaneous commands from seeding twice.
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [2026102701])
        if not options.accounts_only and not options.replace:
            if AuditTrail.objects.filter(what_performed=COMPLETION_MARKER).exists():
                print("Already seeded. Existing accounts, hog surveys, and operations were left unchanged.")
                return
            if PermitApplication.objects.exists():
                print("Existing permit operations found. Seeding skipped to avoid duplicating data.")
                return
    barangays = list(Barangay.objects.order_by("pk"))
    if not barangays and options.mode == "apply" and not options.accounts_only:
        from scripts.barangay import run as seed_barangays
        seed_barangays()
        barangays = list(Barangay.objects.order_by("pk"))
    if not barangays:
        raise ValueError("No barangays found. Run 'python manage.py runscript barangay' first.")
    as_of_date = reference_date(options.as_of)
    current_period = quarter_of(as_of_date)
    current_q_end = quarter_end(*current_period)
    surveys = []
    if not options.accounts_only:
        # Include the current in-progress quarter so live operational permits
        # always reconcile against HogSurvey records in the same quarter.
        generation_horizon = current_q_end if current_q_end > as_of_date else as_of_date
        surveys, _ = generate_history(barangays, generation_horizon, options.seed)
        if current_q_end > as_of_date:
            q_start = datetime.date(current_period[0], (current_period[1] - 1) * 3 + 1, 1)
            span_days = max(0, (as_of_date - q_start).days)
            for record in surveys:
                if record.survey_date > as_of_date:
                    day_rng = random.Random(
                        f"{options.seed}:in_progress:{record.barangay.name}:{record.farmer_name}"
                    )
                    record.survey_date = q_start + timedelta(days=day_rng.randint(0, span_days))
    if options.mode == "preview":
        if options.accounts_only:
            print("Account seed preview (no data changed)")
        else:
            report = preview(surveys)
            print("Operations seed preview (no data changed)")
            print(f"  Validation: {'Passed' if report['valid'] else 'Failed'}")
            print(f"  Survey records: {report['record_count']:,}")
            print(f"  Barangays: {len(report['classifications']):,}")
            print(f"  Survey dates: {report['date_from']} to {report['date_to']}")
            print(f"  Latest quarter population: {report['current_population_total']:,}")
            for error in report['errors']:
                print(f"  Error: {error}")
        print("  No login accounts were created or updated.")
        print("  To seed data: python manage.py runscript seed_realistic_operations")
        return
    clean = options.replace
    from apps.maps.survey_generation import barangay_key
    by_name = {barangay_key(b.name): b for b in barangays}
    lutucan_bg = by_name.get("lutucan 1")
    castanas_bg = by_name.get("castanas")
    bucal_bg = by_name.get("bucal")
    if not all((lutucan_bg, castanas_bg, bucal_bg)):
        raise ValueError("Account seeding requires Lutucan 1, Castanas, and Bucal barangays. No account changes were saved.")

    # Serialize cooperating seed runs before checking or creating accounts.
    list(Barangay.objects.select_for_update().order_by("pk"))

    # 1. Clean up operational data if requested
    if clean:
        AuditTrail.objects.all().delete()
        PrivacyConsentLog.objects.all().delete()
        Notification.objects.all().delete()
        SMSLog.objects.all().delete()
        InspectorLogs.objects.all().delete()
        PaymentHistory.objects.all().delete()
        IssuedPermit.objects.all().delete()
        OPVValidation.objects.all().delete()
        OCRValidationResult.objects.all().delete()
        SubmittedDocument.objects.all().delete()
        PermitApplicationDocument.objects.all().delete()
        TransportOrigin.objects.all().delete()
        PermitApplication.objects.all().delete()
        FarmerDocument.objects.all().delete()
        CachedInsight.objects.all().delete()

    # Ensure MunicipalConfig
    if not options.accounts_only:
        MunicipalConfig.objects.get_or_create(
            id=1,
            defaults={
                'vet_health_cert_fee': Decimal("50.00"),
                'transport_pass_fee': Decimal("50.00"),
                'local_transport_permit_fee': Decimal("50.00"),
                'validity_days': 2,
                'oic_name': "AMALITA C. AMORES",
                'oic_title': "OIC - Municipal Agriculturist"
            }
        )

    # 3. Create / Standardize Key Users Across All Roles

    account_results = {"created": [], "existing": []}

    def get_or_create_user(username, role, first_name, last_name, barangay=None, phone_suffix="0001", is_staff_user=False, verification_status=User.VerificationStatus.VERIFIED):
        email = f"{username}@sariaya.gov.ph" if role in ['Agri', 'Opv', 'Admin', 'Barangay'] else f"{username}@gmail.com"
        phone = f"0917{phone_suffix}"

        user, created = User.objects.get_or_create(
            username=username,
            defaults={
                'role': role,
                'email': email,
                'phone_no': phone,
                'first_name': first_name,
                'last_name': last_name,
                'address': f"{barangay.name if barangay else 'Poblacion'}, Sariaya, Quezon",
                'barangay': barangay,
                'receive_sms': False,
                'is_active': True,
                'is_staff': is_staff_user or (role in ['Admin', 'Agri']),
                'is_superuser': (role == 'Admin' and username == 'admin'),
                'verification_status': verification_status,
                'verification_remarks': "Verified official municipal account." if verification_status == User.VerificationStatus.VERIFIED else "",
                'verified_at': timezone.now() if verification_status == User.VerificationStatus.VERIFIED else None
            }
        )
        if not created:
            # Django createsuperuser leaves our custom role at its Farmer default.
            if username == "admin" and role == "Admin" and user.role == "Farmer" and user.is_staff and user.is_superuser:
                user.role = "Admin"
                user.save(update_fields=["role"])
            if user.role != role:
                raise ValueError(f"Existing account '{username}' has role '{user.role}', expected '{role}'. No account changes were saved.")
            account_results["existing"].append(username)
            return user
        if created:
            user.set_password("password123")
            user.save(update_fields=["password"])
            account_results["created"].append(username)

        # Record DPA Privacy Consent
        PrivacyConsentLog.objects.get_or_create(
            user=user,
            consent_version="v1.0-2026",
            defaults={
                'consent_scope': "registration_kyc_transport",
                'ip_address': "127.0.0.1",
                'user_agent': "FarmPass Seed Engine/2.0"
            }
        )
        return user

    def print_account_summary():
        print(f"  Accounts created: {len(account_results['created'])}")
        print(f"  Existing accounts preserved: {len(account_results['existing'])}")
        if account_results['created']:
            print(f"  New usernames: {', '.join(account_results['created'])}")
            print("  Password for newly created accounts: password123")
        print("  Existing passwords, roles, and activation status were preserved.")

    # Admin User
    admin_user = get_or_create_user("admin", "Admin", "Municipal", "Administrator", None, "0000", True)

    # Municipal Agriculture Officers (Office of the Municipal Agriculturist - OMA Sariaya)
    agri_officers = [
        get_or_create_user("agri_user123", "Agri", "Armando", "Agripino", None, "1001", True),
        get_or_create_user("agri_officer_luis", "Agri", "Luis", "Santos", None, "1002", True),
        get_or_create_user("agri_officer_sandra", "Agri", "Sandra", "Reyes", None, "1003", True),
    ]

    # Office of the Provincial Veterinarian (OPV Quezon) Staff
    opv_staffs = [
        get_or_create_user("opv_user123", "Opv", "Olivia", "Providencia", None, "2001", False),
        get_or_create_user("opv_staff_rose", "Opv", "Rosemary", "Cruz", None, "2002", False),
        get_or_create_user("opv_staff_mark", "Opv", "Mark", "Alcantara", None, "2003", False),
    ]

    # Field Checkpoint Livestock Inspectors
    inspectors = [
        get_or_create_user("inspector_mario", "Inspector", "Mario", "Dalisay", None, "3001", False),
        get_or_create_user("inspector_clara", "Inspector", "Clara", "De Guzman", None, "3002", False),
        get_or_create_user("inspector_juan", "Inspector", "Juan", "Luna", None, "3003", False),
    ]

    # Barangay Officials — preserve the 3 named demo accounts, then ensure
    # every remaining barangay in Sariaya has its own dedicated Barangay Officer.
    BARANGAY_OFFICER_NAMES = [
        ("Arturo", "Mendoza"), ("Leticia", "Bautista"), ("Danilo", "Aquino"), ("Teresita", "Soriano"),
        ("Ramon", "Navarro"), ("Rowena", "Salazar"), ("Arnel", "Pascual"), ("Jocelyn", "Ramos"),
        ("Wilfredo", "Gomez"), ("Corazon", "Ocampo"), ("Edgardo", "Villanueva"), ("Marilyn", "De Leon"),
        ("Reynaldo", "Pineda"), ("Evelyn", "Rosales"), ("Ferdinand", "Tolentino"), ("Ligaya", "Dizon"),
        ("Eduardo", "Mercado"), ("Myrna", "Aguilar"), ("Rolando", "Magno"), ("Remedios", "Corpuz"),
        ("Virgilio", "Padilla"), ("Estrella", "Cabrera"), ("Marcelino", "Manalo"), ("Aurora", "Galvez"),
        ("Crisanto", "Marquez"), ("Gloria", "Del Rosario"), ("Domingo", "Enriquez"), ("Imelda", "Fajardo"),
        ("Nicanor", "Bernardo"), ("Fe", "Estrada"), ("Alfredo", "Guevara"), ("Norma", "Ignacio"),
        ("Efren", "Javier"), ("Sonia", "Lazaro"), ("Jaime", "Macaraeg"), ("Lorna", "Nolasco"),
        ("Celso", "Panganiban"), ("Nelia", "Quinto"), ("Oscar", "Robles"), ("Vicky", "Salvador"),
        ("Benito", "Tiongson"), ("Lydia", "Urbano"), ("Gregorio", "Valenzuela"), ("Zenaida", "Zamora"),
    ]

    def _barangay_officer_username(bg_name: str) -> str:
        ascii_name = unicodedata.normalize("NFKD", bg_name or "").encode("ascii", "ignore").decode("ascii")
        slug = re.sub(r"[^a-z0-9]+", "_", ascii_name.lower()).strip("_")
        return f"brgy_{slug}"[:30]

    barangay_officials = [
        get_or_create_user("brgy_lutucan", "Barangay", "Ernesto", "Vega", lutucan_bg, "4001", False),
        get_or_create_user("brgy_castanas", "Barangay", "Rodrigo", "Castillo", castanas_bg, "4002", False),
        get_or_create_user("brgy_bucal", "Barangay", "Maria", "Hernandez", bucal_bg, "4003", False),
    ]
    assigned_bg_ids = {lutucan_bg.id, castanas_bg.id, bucal_bg.id}
    used_usernames = {"brgy_lutucan", "brgy_castanas", "brgy_bucal"}

    officer_idx = 0
    for bg in sorted(barangays, key=lambda b: b.name.lower()):
        if bg.id in assigned_bg_ids:
            continue
        base_username = _barangay_officer_username(bg.name)
        username = base_username
        suffix = 2
        while username in used_usernames:
            username = f"{base_username[:27]}_{suffix}"
            suffix += 1
        used_usernames.add(username)
        fname, lname = BARANGAY_OFFICER_NAMES[officer_idx % len(BARANGAY_OFFICER_NAMES)]
        phone_suffix = f"{4004 + officer_idx:04d}"
        barangay_officials.append(
            get_or_create_user(username, "Barangay", fname, lname, bg, phone_suffix, False)
        )
        officer_idx += 1

    # Registered Hog Raisers / Farmers across Sariaya Barangays
    farmer_seed_data = [
        ("jerwin_nico", "Jerwin", "Nico", lutucan_bg, "5001"),
        ("farmer_lucio", "Lucio", "Valdez", castanas_bg, "5002"),
        ("farmer_kristel", "Kristel", "Santos", bucal_bg, "5003"),
        ("farmer_dondon", "Dondon", "Ramos", random.choice(barangays), "5004"),
        ("farmer_analyn", "Analyn", "Perez", random.choice(barangays), "5005"),
        ("farmer_bryan", "Bryan", "Gomez", random.choice(barangays), "5006"),
        ("farmer_elena", "Elena", "Torres", random.choice(barangays), "5007"),
        ("farmer_nestor", "Nestor", "Aquino", random.choice(barangays), "5008"),
        ("farmer_renato", "Renato", "Villanueva", random.choice(barangays), "5009"),
        ("farmer_marites", "Marites", "De Chavez", random.choice(barangays), "5010"),
        ("farmer_pedro", "Pedro", "Alcala", random.choice(barangays), "5011"),
        ("farmer_lourdes", "Lourdes", "Custodio", random.choice(barangays), "5012"),
    ]

    farmers = []
    for f_idx, (uname, fname, lname, bg, pnum) in enumerate(farmer_seed_data):
        farmer_user = get_or_create_user(uname, "Farmer", fname, lname, bg, pnum, False, User.VerificationStatus.VERIFIED)
        farmers.append(farmer_user)

        if options.accounts_only or uname in account_results["existing"]:
            continue

        # Seed Verified Farmer KYC Documents
        hl_file, _ = get_shared_sample_media("farmer_licenses", "png")
        tcr_file, _ = get_shared_sample_media("farmer_licenses", "png")

        FarmerDocument.objects.update_or_create(
            user=farmer_user,
            document_type=FarmerDocument.DocumentType.HANDLERS_LICENSE,
            defaults={
                'file': hl_file,
                'license_number': f"HL-2026-SAR-{f_idx+1000:04d}",
                'expiration_date': timezone.now().date() + timedelta(days=365),
                'extracted_data': {
                    "license_type": "Handler's License",
                    "full_name": f"{fname} {lname}",
                    "issued_by": "Bureau of Animal Industry (BAI) Region IV-A",
                    "status": "VALID"
                },
                'ocr_status': "PROCESSED",
                'is_verified': True
            }
        )

        FarmerDocument.objects.update_or_create(
            user=farmer_user,
            document_type=FarmerDocument.DocumentType.TRANSPORT_CARRIER_REG,
            defaults={
                'file': tcr_file,
                'license_number': f"TCR-2026-SAR-{f_idx+2000:04d}",
                'expiration_date': timezone.now().date() + timedelta(days=365),
                'extracted_data': {
                    "carrier_type": "Livestock Carrier Van",
                    "owner": f"{fname} {lname}",
                    "plate_number": SAMPLE_VEHICLES[f_idx % len(SAMPLE_VEHICLES)]['plate'],
                    "status": "VALID"
                },
                'ocr_status': "PROCESSED",
                'is_verified': True
            }
        )

    if options.accounts_only:
        print("Account seeding completed")
        print_account_summary()
        return

    # 4. Shared deterministic quarterly census generation.
    apply_records(surveys, replace=clean)

    # 5. Generate Realistic Operational Applications & Lifecycle Data
    # Build quarterly HogSurvey stock & raiser lookup first so every seeded permit
    # falls within a surveyed quarter and strictly uses barangays with HogSurvey stock.
    from apps.maps.census import normalize as normalize_farmer_name, quarter_end

    barangay_by_id = {b.id: b for b in barangays}
    latest_raiser_survey = {}
    for s in HogSurvey.objects.filter(survey_date__isnull=False).only(
        "id", "barangay_id", "farmer_name", "contact_number", "survey_date", "total_pigs"
    ):
        q = (s.survey_date.month - 1) // 3 + 1
        period_key = (s.survey_date.year, q)
        identity = normalize_farmer_name(s.farmer_name) or ("unnamed", s.pk)
        rec_key = (period_key, s.barangay_id, identity)
        prev = latest_raiser_survey.get(rec_key)
        if prev is None or (s.survey_date, s.pk) > (prev.survey_date, prev.pk):
            latest_raiser_survey[rec_key] = s

    quarter_stock = {}
    quarter_farmers = {}
    for (period_key, bg_id, _), s in latest_raiser_survey.items():
        if s.total_pigs <= 0:
            continue
        quarter_stock.setdefault(period_key, {})
        quarter_stock[period_key][bg_id] = quarter_stock[period_key].get(bg_id, 0) + int(s.total_pigs)
        if s.farmer_name:
            quarter_farmers.setdefault((period_key, bg_id), []).append(
                (s.farmer_name.strip(), (s.contact_number or "").strip())
            )

    sorted_survey_periods = sorted(quarter_stock.keys())
    released_outflows = {}  # (period_key, bg_id) -> cumulative RELEASED pigs

    if options.as_of:
        now = timezone.make_aware(
            datetime.datetime.combine(as_of_date, datetime.time(16, 0, 0)),
            timezone.get_current_timezone(),
        )
    else:
        now = timezone.now()
    end_date = as_of_date
    start_date = end_date - timedelta(days=months * 30)

    def _resolve_stock_period(year, quarter):
        period = (year, quarter)
        if period in quarter_stock:
            return period
        return None

    # Seasonal trading weights (Jan-Dec)
    seasonal_weights = (
        0.55, 0.60, 0.65,
        0.95, 1.05, 1.00,
        0.85, 1.15, 1.00,
        1.35, 1.50, 1.75,
    )
    historical_days = []
    historical_weights = []
    prior_30_days = []
    recent_30_days = []
    recent_14_days = []

    total_days = (end_date - start_date).days + 1
    for day_offset in range(total_days):
        day = start_date + timedelta(days=day_offset)
        days_ago = (end_date - day).days
        if days_ago <= 13:
            recent_14_days.append(day)
        elif days_ago <= 29:
            recent_30_days.append(day)
        elif days_ago <= 59:
            prior_30_days.append(day)
        else:
            if day.weekday() == 6:
                continue
            historical_days.append(day)
            historical_weights.append(seasonal_weights[day.month - 1])

    # Allocate operational records so recent 14d, 30d, prior 30d, and full 12m history are all richly populated
    n_recent_14 = max(16, int(total_applications * 0.14))
    n_recent_15_30 = max(14, int(total_applications * 0.14))
    n_prior_30 = max(20, int(total_applications * 0.22))
    n_historical = max(0, total_applications - n_recent_14 - n_recent_15_30 - n_prior_30)

    sampled_days = []
    if historical_days and n_historical > 0:
        sampled_days.extend(random.choices(historical_days, weights=historical_weights, k=n_historical))
    if prior_30_days:
        sampled_days.extend(random.choices(prior_30_days, k=n_prior_30))
    if recent_30_days:
        sampled_days.extend(random.choices(recent_30_days, k=n_recent_15_30))
    if recent_14_days:
        sampled_days.extend(random.choices(recent_14_days, k=n_recent_14))

    timestamps = []
    for day in sampled_days:
        hour = random.randint(7, 16)
        minute = random.randint(0, 59)
        second = random.randint(0, 59)
        app_dt = timezone.make_aware(
            datetime.datetime.combine(day, datetime.time(hour, minute, second)),
            timezone.get_current_timezone(),
        )
        if app_dt > now:
            app_dt = now - timedelta(minutes=random.randint(15, 240))
        timestamps.append(app_dt)

    timestamps.sort()
    latest_ts = timestamps[-1] if timestamps else now
    active_queue_cutoff = now - timedelta(hours=72)

    active_status_weights = [
        ('DRAFT', 0.05), ('SUBMITTED', 0.12), ('RESUBMISSION', 0.05),
        ('OCR_VALIDATED', 0.08), ('MANUAL', 0.07), ('FORWARDED_TO_OPV', 0.14),
        ('OPV_VALIDATED', 0.10), ('OPV_REJECTED', 0.08), ('PAYMENT_PENDING', 0.12),
        ('RELEASED', 0.19)
    ]
    recent_statuses, recent_weights = zip(*active_status_weights)

    guaranteed_demo_statuses = [
        'DRAFT', 'SUBMITTED', 'RESUBMISSION', 'OCR_VALIDATED',
        'MANUAL', 'FORWARDED_TO_OPV', 'OPV_VALIDATED', 'PAYMENT_PENDING',
        'RELEASED', 'OPV_REJECTED'
    ]
    dest_weights = [d.get("weight", 10) for d in DESTINATION_CATALOG]
    rej_remarks, rej_weights = zip(*OPV_REJECTION_REMARKS)

    def _sample_opv_turnaround():
        bucket = random.choices(
            ("under_2h", "2_to_6h", "6_to_24h", "over_24h"),
            weights=(0.35, 0.40, 0.18, 0.07),
            k=1,
        )[0]
        if bucket == "under_2h":
            return timedelta(minutes=random.randint(25, 110))
        if bucket == "2_to_6h":
            return timedelta(minutes=random.randint(125, 350))
        if bucket == "6_to_24h":
            return timedelta(hours=random.randint(6, 22))
        return timedelta(hours=random.randint(25, 42))

    apps_created = 0
    rejections_seeded = 0

    def _pick_correlated_barangay(year, quarter, exclude_ids=None):
        exclude_ids = exclude_ids or set()
        period_key = _resolve_stock_period(year, quarter)
        stock_map = quarter_stock.get(period_key, {}) if period_key else {}

        eligible_bgs = []
        eligible_weights = []
        headroom_bgs = []
        headroom_weights = []

        for bg_id, stock in stock_map.items():
            if bg_id in exclude_ids or bg_id not in barangay_by_id or stock <= 0:
                continue
            bg_obj = barangay_by_id[bg_id]
            used = released_outflows.get((period_key, bg_id), 0)
            remaining_stock = stock - used
            if remaining_stock <= 0:
                continue
            cap = max(6, int(stock * 0.42))
            remaining_cap = cap - used
            headroom_bgs.append(bg_obj)
            headroom_weights.append(remaining_stock)
            if remaining_cap > 0:
                eligible_bgs.append(bg_obj)
                eligible_weights.append(remaining_cap)

        if eligible_bgs:
            return random.choices(eligible_bgs, weights=eligible_weights, k=1)[0]
        if headroom_bgs:
            return random.choices(headroom_bgs, weights=headroom_weights, k=1)[0]
        return None

    with transaction.atomic():
        for idx, created_at in enumerate(timestamps):
            farmer = random.choice(farmers)
            dest_info = random.choices(DESTINATION_CATALOG, weights=dest_weights, k=1)[0]
            vehicle_info = random.choice(SAMPLE_VEHICLES)

            is_active_window = created_at >= active_queue_cutoff
            last_records_start = total_applications - len(guaranteed_demo_statuses)

            if idx >= last_records_start:
                status = guaranteed_demo_statuses[idx - last_records_start]
                created_at = now - timedelta(hours=random.randint(2, 48))
            elif not is_active_window:
                status = 'RELEASED' if random.random() < 0.88 else 'OPV_REJECTED'
            else:
                status = random.choices(recent_statuses, weights=recent_weights, k=1)[0]

            raw_transport_date = (created_at + timedelta(days=random.randint(0, 3))).date()
            transport_date = min(raw_transport_date, end_date)
            if status == 'RELEASED' and idx >= last_records_start:
                transport_date = end_date
            purpose_text = f"{dest_info['purpose']} Transport via {vehicle_info['type']} (Plate: {vehicle_info['plate']})."

            # 1. Create PermitApplication
            app = PermitApplication.objects.create(
                farmer=farmer,
                status=status,
                destination=dest_info['name'],
                transport_date=transport_date,
                purpose=purpose_text,
                is_issued=(status == 'RELEASED'),
                is_checked=False
            )

            AuditTrail.objects.create(
                who_performed=farmer,
                target_user=farmer,
                action_type=AuditTrail.ActionType.CREATE,
                what_performed=f"[APPLICATION_CREATED] - Farmer {farmer.get_full_name()} initiated Transport Permit application ({app.application_id}).",
                ip_address="127.0.0.1",
                user_agent="FarmPass Seed Engine/2.0",
                when_performed=created_at
            )

            SMSLog.objects.create(
                phone_number=farmer.phone_no,
                message_type=SMSLog.Type.OTP,
                status_captured="success",
                send_at=created_at
            )

            submitted_at = None
            if status != 'DRAFT':
                submitted_at = created_at + timedelta(minutes=random.randint(15, 180))

                AuditTrail.objects.create(
                    who_performed=farmer,
                    target_user=farmer,
                    action_type=AuditTrail.ActionType.UPDATE,
                    what_performed=f"[APPLICATION_SUBMITTED] - Application #{app.pk} ({app.application_id}) submitted for municipal validation.",
                    ip_address="127.0.0.1",
                    user_agent="FarmPass Seed Engine/2.0",
                    when_performed=submitted_at
                )

                SMSLog.objects.create(
                    phone_number=farmer.phone_no,
                    message_type=SMSLog.Type.NOTIFICATION,
                    status_captured="success",
                    send_at=submitted_at
                )

                Notification.objects.create(
                    recipient=farmer,
                    type=Notification.Type.INFO,
                    title="Permit Application Submitted",
                    message=f"Your permit application {app.application_id} for transport to {dest_info['name'][:30]}... has been received.",
                    sent_at=submitted_at
                )

                # Seed Application-Level Documents (PermitApplicationDocument)
                app_doc_types = [
                    PermitApplicationDocument.DocumentType.TRADERS_PASS,
                    PermitApplicationDocument.DocumentType.HANDLERS_LICENSE,
                    PermitApplicationDocument.DocumentType.TRANSPORT_CARRIER_REG,
                ]
                for adtype in app_doc_types:
                    doc_filename, _ = get_shared_sample_media("submitted_docs", "png")
                    PermitApplicationDocument.objects.create(
                        application=app,
                        document_type=adtype,
                        file=doc_filename
                    )

                # 2. Transport Origins & Breakdown (strictly from barangays with HogSurvey stock)
                t_quarter = (transport_date.month - 1) // 3 + 1
                t_period = _resolve_stock_period(transport_date.year, t_quarter)
                stock_map = quarter_stock.get(t_period, {}) if t_period else {}

                origin_bg = _pick_correlated_barangay(transport_date.year, t_quarter)
                chosen_bgs = [origin_bg] if origin_bg is not None else []
                num_origins = 1 if random.random() < 0.85 else 2
                if origin_bg is not None and num_origins > 1:
                    other_bg = _pick_correlated_barangay(
                        transport_date.year, t_quarter, exclude_ids={origin_bg.id}
                    )
                    if other_bg is not None and other_bg.id != origin_bg.id:
                        chosen_bgs.append(other_bg)

                origins = []
                total_swine_in_app = 0

                for bg_item in chosen_bgs:
                    bg_stock = stock_map.get(bg_item.id, 0)
                    used_outflow = released_outflows.get((t_period, bg_item.id), 0)
                    remaining_stock = max(0, bg_stock - used_outflow)
                    if remaining_stock <= 0:
                        continue
                    bg_cap = min(remaining_stock, max(6, int(bg_stock * 0.42)))
                    remaining_cap = max(1, min(remaining_stock, bg_cap - used_outflow))

                    batch_total = min(random.randint(4, 18), remaining_cap, remaining_stock)
                    inahin_count = min(random.randint(1, 3), batch_total) if "breeding" in dest_info['purpose'].lower() else 0
                    rem = batch_total - inahin_count
                    barako_count = 1 if (inahin_count > 0 and rem > 0 and random.random() < 0.3) else 0
                    rem -= barako_count
                    bulaw_count = min(random.randint(0, 2), rem) if (rem > 0 and random.random() < 0.2) else 0
                    rem -= bulaw_count
                    starter_count = 0
                    fattener_count = int(rem * random.uniform(0.60, 0.90)) if rem > 0 else 0
                    grower_count = rem - fattener_count

                    total_origin_pigs = fattener_count + grower_count + bulaw_count + starter_count + inahin_count + barako_count
                    if total_origin_pigs == 0:
                        fattener_count = batch_total
                        total_origin_pigs = batch_total

                    if status == 'RELEASED':
                        released_outflows[(t_period, bg_item.id)] = used_outflow + total_origin_pigs

                    total_swine_in_app += total_origin_pigs

                    survey_raisers = quarter_farmers.get((t_period, bg_item.id), [])
                    if survey_raisers:
                        src_name, src_phone = random.choice(survey_raisers)
                        source_farmer_name = src_name
                        source_phone_no = src_phone or farmer.phone_no
                    else:
                        source_farmer_name = f"{farmer.get_full_name()} ({bg_item.name} Farm)"
                        source_phone_no = farmer.phone_no

                    origin = TransportOrigin(
                        application=app,
                        barangay=bg_item,
                        source_farmer_name=source_farmer_name,
                        source_phone_no=source_phone_no,
                        number_of_pigs=total_origin_pigs,
                        fattener=fattener_count,
                        grower=grower_count,
                        bulaw=bulaw_count,
                        starter=starter_count,
                        inahin=inahin_count,
                        barako=barako_count
                    )
                    origin.save_base(raw=True)
                    origins.append(origin)

                # 3. Origin-Scoped Submitted Documents (CIS & Endorsement)
                origin_doc_types = [SubmittedDocument.DocumentType.CIS]
                if random.random() < 0.80:
                    origin_doc_types.append(SubmittedDocument.DocumentType.ENDORSEMENT_CERTIFICATE)

                mao_reviewed_statuses = {
                    'FORWARDED_TO_OPV', 'OPV_VALIDATED', 'OPV_REJECTED',
                    'PERMIT_ISSUED', 'PAYMENT_PENDING', 'RELEASED',
                }
                is_mao_reviewed = status in mao_reviewed_statuses
                reviewer = random.choice(agri_officers) if is_mao_reviewed else None

                for origin in origins:
                    for dtype in origin_doc_types:
                        doc_filename, doc_sha256 = get_shared_sample_media("submitted_docs", "png")

                        sub_doc = SubmittedDocument.objects.create(
                            origin=origin,
                            document_type=dtype,
                            file=doc_filename,
                            sha256=doc_sha256,
                            reviewed_by=reviewer,
                            reviewed_at=(
                                submitted_at + timedelta(minutes=random.randint(15, 60))
                                if is_mao_reviewed else None
                            ),
                            reviewed_sha256=doc_sha256 if is_mao_reviewed else "",
                        )

                        ocr_time = submitted_at + timedelta(minutes=random.randint(2, 12))

                        if status in ['DRAFT', 'SUBMITTED', 'MANUAL']:
                            ocr_status = OCRValidationResult.ValidationStatus.PASSED if random.random() < 0.7 else OCRValidationResult.ValidationStatus.MANUAL
                        elif status == 'RESUBMISSION':
                            ocr_status = OCRValidationResult.ValidationStatus.MANUAL
                        else:
                            ocr_status = OCRValidationResult.ValidationStatus.PASSED if random.random() < 0.85 else OCRValidationResult.ValidationStatus.OVERRIDDEN

                        extracted_metadata = {
                            "document_type": str(dtype),
                            "document_number": f"{dtype[:3].upper()}-SAR-{created_at.year}-{random.randint(10000, 99999)}",
                            "owner_name": f"{farmer.first_name} {farmer.last_name}",
                            "origin_barangay": origin.barangay.name,
                            "expiry_date": str(transport_date + timedelta(days=random.randint(45, 365))),
                            "vehicle_plate": vehicle_info['plate'],
                            "confidence_score": round(random.uniform(0.91, 0.99), 4),
                            "issuing_office": "Municipal Agriculture Office - Sariaya, Quezon"
                        }

                        ocr_record = OCRValidationResult.objects.create(
                            document=sub_doc,
                            status=ocr_status,
                            extracted_field=extracted_metadata,
                            remarks={
                                "verification": "Standard template verified, official seal detected.",
                                "legibility": "Clear, all fields extracted with high confidence."
                            },
                            provider="ocrspace",
                            validated_at=ocr_time
                        )

                        if ocr_status == OCRValidationResult.ValidationStatus.OVERRIDDEN:
                            override_time = ocr_time + timedelta(minutes=random.randint(15, 60))
                            officer = random.choice(agri_officers)
                            ocr_record.manually_overridden = True
                            ocr_record.overridden_by = officer
                            ocr_record.overridden_at = override_time
                            ocr_record.overridden_fields = {
                                "remarks": "Visual verification confirmed. Wet signature verified against barangay records."
                            }
                            ocr_record.save()

                            AuditTrail.objects.create(
                                who_performed=officer,
                                target_user=farmer,
                                action_type=AuditTrail.ActionType.VERIFY,
                                what_performed=f"[OCR_MANUAL_OVERRIDE] - Document #{sub_doc.pk} ({sub_doc.get_document_type_display()}) manually approved by {officer.get_full_name()}.",
                                ip_address="127.0.0.1",
                                user_agent="FarmPass Seed Engine/2.0",
                                when_performed=override_time
                            )

                # 4. OPV Validation (Quezon Provincial Veterinary Review)
                opv_eligible = status in ['OPV_VALIDATED', 'OPV_REJECTED', 'PAYMENT_PENDING', 'RELEASED']
                opv_time = None
                payment_time = None
                if opv_eligible:
                    opv_time = min(submitted_at + _sample_opv_turnaround(), now - timedelta(minutes=5))
                    if opv_time <= submitted_at:
                        opv_time = submitted_at + timedelta(minutes=30)
                    opv_staff = random.choice(opv_staffs)
                    opv_status = OPVValidation.Status.REJECTED if status == 'OPV_REJECTED' else OPVValidation.Status.VALIDATED

                    if opv_status == OPVValidation.Status.VALIDATED:
                        vhc_file, _ = get_shared_sample_media("opv_docs/vhc", "png")
                        pass_file, _ = get_shared_sample_media("opv_docs/pass", "png")
                        remarks_msg = f"Veterinary Health Inspection cleared. All {total_swine_in_app} swine certified free from ASF and clinical signs of contagious diseases."
                    else:
                        vhc_file = None
                        pass_file = None
                        if opv_time >= now - timedelta(days=30):
                            remarks_msg = rej_remarks[rejections_seeded % len(rej_remarks)]
                        else:
                            remarks_msg = random.choices(rej_remarks, weights=rej_weights, k=1)[0]
                        rejections_seeded += 1

                    opv_val = OPVValidation.objects.create(
                        application=app,
                        opv_staff=opv_staff,
                        status=opv_status,
                        remarks=remarks_msg,
                        validated_at=opv_time,
                        veterinary_health_certificate=vhc_file,
                        transportation_pass=pass_file
                    )

                    AuditTrail.objects.create(
                        who_performed=opv_staff,
                        target_user=farmer,
                        action_type=AuditTrail.ActionType.VERIFY,
                        what_performed=f"[OPV_REVIEW_{opv_status}] - Provincial Veterinary Officer {opv_staff.get_full_name()} marked Application #{app.pk} as {opv_status}.",
                        ip_address="127.0.0.1",
                        user_agent="FarmPass Seed Engine/2.0",
                        when_performed=opv_time
                    )

                    Notification.objects.create(
                        recipient=farmer,
                        type=Notification.Type.SUCCESS if opv_status == OPVValidation.Status.VALIDATED else Notification.Type.WARNING,
                        title=f"OPV Review: {opv_val.get_status_display()}",
                        message=remarks_msg,
                        sent_at=opv_time
                    )

                    SMSLog.objects.create(
                        phone_number=farmer.phone_no,
                        message_type=SMSLog.Type.NOTIFICATION,
                        status_captured="success",
                        send_at=opv_time
                    )

                    # 5. Issued Permit & Payment Records
                    has_permit = status in ['PAYMENT_PENDING', 'RELEASED']
                    if has_permit:
                        issued_time = opv_time + timedelta(minutes=random.randint(10, 45))
                        permit_number = f"LP{created_at.strftime('%y')}-{idx+1000:04d}-{random.randint(10,99)}"
                        qr_token = str(uuid.uuid4())
                        is_paid = (status == 'RELEASED')

                        pay_method = (
                            IssuedPermit.PaymentMethodChoices.ONLINE
                            if is_paid
                            else ""
                        )

                        aic_number = f"AIC-{issued_time.strftime('%m%d')}-{random.randint(100, 999):03d}-{issued_time.strftime('%y')}"

                        if is_paid:
                            permit_pdf_path, _ = get_shared_sample_media("issued_docs/permits", "pdf")
                            aic_pdf_path, _ = get_shared_sample_media("issued_docs/aic", "pdf")
                        else:
                            permit_pdf_path = None
                            aic_pdf_path = None

                        issued_permit = IssuedPermit.objects.create(
                            permit_number=permit_number,
                            application=app,
                            issued_by=opv_staff,
                            qr_token=qr_token,
                            is_paid=is_paid,
                            payment_method=pay_method,
                            permit_fee=Decimal("150.00"),
                            permit_pdf=permit_pdf_path if is_paid else None,
                            aic_number=aic_number if is_paid else "",
                            aic_pdf=aic_pdf_path if is_paid else None,
                            date_issued=issued_time.date(),
                            valid_until=issued_time.date() + timedelta(days=2)
                        )

                        # Synchronize PermitApplication AIC, MAO confirmation, and issuance fields
                        mao_officer = random.choice(agri_officers)
                        app.is_issued = is_paid
                        app.issued_at = issued_time if is_paid else None
                        app.aic_number = aic_number if is_paid else ""
                        app.aic_pdf = aic_pdf_path if is_paid else None
                        app.aic_issued_at = issued_time if is_paid else None
                        app.mao_confirmed_by = mao_officer
                        app.mao_confirmed_at = issued_time
                        app.mao_confirmation_reference = f"MAO-CERT-{issued_time.strftime('%Y%m%d')}-{idx + 100:04d}"
                        app.save()

                        AuditTrail.objects.create(
                            who_performed=opv_staff,
                            target_user=farmer,
                            action_type=AuditTrail.ActionType.CREATE,
                            what_performed=f"[PERMIT_ISSUED] - Local Transport Permit #{permit_number} prepared by OPV Staff {opv_staff.get_full_name()}.",
                            ip_address="127.0.0.1",
                            user_agent="FarmPass Seed Engine/2.0",
                            when_performed=issued_time
                        )

                        # Payment History (~78% Digital SUCCESS, ~22% OTC CONFIRMED)
                        payment_time = min(issued_time + timedelta(minutes=random.randint(15, 120)), now - timedelta(minutes=2))
                        is_otc = is_paid and (random.random() < 0.22)
                        if not is_paid:
                            pay_status = PaymentHistory.Status.PENDING
                            pay_channel = random.choice(['gcash', 'paymaya', 'card', 'qrph'])
                            confirming_officer = None
                        elif is_otc:
                            pay_status = PaymentHistory.Status.CONFIRMED
                            pay_channel = 'otc'
                            confirming_officer = mao_officer
                        else:
                            pay_status = PaymentHistory.Status.SUCCESS
                            pay_channel = random.choice(['gcash', 'paymaya', 'card', 'qrph'])
                            confirming_officer = None

                        pay_history = PaymentHistory.objects.create(
                            issued_permit=issued_permit,
                            method=pay_channel,
                            status=pay_status,
                            amount=150,
                            gateway_payment_id=f"py-{uuid.uuid4().hex[:20]}" if (is_paid and not is_otc) else "",
                            gateway_session_id=f"ps-{uuid.uuid4().hex[:20]}" if (is_paid and not is_otc) else "",
                            gateway_request_id=f"pr-{uuid.uuid4().hex[:20]}" if (is_paid and not is_otc) else "",
                            confirmed_by=confirming_officer,
                            confirmed_at=payment_time if is_paid else None,
                            or_number=f"{random.randint(1000000, 9999999)}" if is_paid else ""
                        )
                        PaymentHistory.objects.filter(pk=pay_history.pk).update(created_at=issued_time)

                        if is_paid:
                            AuditTrail.objects.create(
                                who_performed=confirming_officer or admin_user,
                                target_user=farmer,
                                action_type=AuditTrail.ActionType.UPDATE,
                                what_performed=f"[PAYMENT_CONFIRMED] - Official Receipt #{pay_history.or_number} generated. Payment of PHP 150.00 confirmed for Permit #{permit_number}.",
                                ip_address="127.0.0.1",
                                user_agent="FarmPass Seed Engine/2.0",
                                when_performed=payment_time
                            )

                            Notification.objects.create(
                                recipient=farmer,
                                type=Notification.Type.SUCCESS,
                                title="Transport Permit Released",
                                message=f"Payment verified (OR #{pay_history.or_number}). Permit #{permit_number} is active and valid until {issued_permit.valid_until}.",
                                sent_at=payment_time
                            )

                            SMSLog.objects.create(
                                phone_number=farmer.phone_no,
                                message_type=SMSLog.Type.NOTIFICATION,
                                status_captured="success",
                                send_at=payment_time
                            )

                            # 6. Checkpoint Verification (Field Inspector Logs)
                            is_past_transport = transport_date <= now.date()
                            if is_past_transport and random.random() < 0.80:
                                scan_hour = random.choices(range(24), weights=INSPECTOR_HOUR_WEIGHTS, k=1)[0]
                                scan_min = random.randint(0, 59)
                                scan_time = timezone.make_aware(
                                    datetime.datetime.combine(transport_date, datetime.time(scan_hour, scan_min))
                                )
                                if scan_time > now:
                                    scan_time = now - timedelta(minutes=random.randint(5, 90))

                                if "Lutucan" in dest_info['checkpoint']:
                                    inspector = inspectors[0]
                                elif "Castañas" in dest_info['checkpoint']:
                                    inspector = inspectors[1]
                                else:
                                    inspector = inspectors[2]

                                jitter_lat = random.normalvariate(0, 0.00015)
                                jitter_lng = random.normalvariate(0, 0.00015)
                                cp_lat = dest_info['checkpoint_coords']['lat'] + jitter_lat
                                cp_lng = dest_info['checkpoint_coords']['long'] + jitter_lng

                                inspector_log = InspectorLogs.objects.create(
                                    inspector=inspector,
                                    application=app,
                                    notes=(
                                        f"Scanned at {dest_info['checkpoint']}. Verified {total_swine_in_app} swine onboard "
                                        f"{vehicle_info['type']} ({vehicle_info['plate']}). VHC and AIC seals intact."
                                    ),
                                    lat=cp_lat,
                                    longi=cp_lng
                                )
                                InspectorLogs.objects.filter(pk=inspector_log.pk).update(scanned_at=scan_time)

                                app.is_checked = True
                                app.save()

                                AuditTrail.objects.create(
                                    who_performed=inspector,
                                    target_user=farmer,
                                    action_type=AuditTrail.ActionType.VERIFY,
                                    what_performed=f"[CHECKPOINT_INSPECTED] - Permit #{permit_number} verified at {dest_info['checkpoint']} by Inspector {inspector.get_full_name()}.",
                                    ip_address="127.0.0.1",
                                    user_agent="FarmPass Seed Engine/2.0",
                                    when_performed=scan_time
                                )

                                Notification.objects.create(
                                    recipient=farmer,
                                    type=Notification.Type.INFO,
                                    title="Checkpoint Inspection Verified",
                                    message=f"Your livestock transport passed inspection at {dest_info['checkpoint']} on {transport_date}.",
                                    sent_at=scan_time
                                )

                        # Seeded gateway attempts give the payment timeline failed-attempt entries too.
                        if random.random() < 0.18:
                            attempt_time = issued_time + timedelta(minutes=random.randint(1, 14))
                            AuditTrail.objects.create(
                                who_performed=farmer,
                                target_user=farmer,
                                action_type=AuditTrail.ActionType.UPDATE,
                                what_performed=(
                                    f"[PAYMENT_GATEWAY_ERROR] - Xendit returned HTTP 401 (account_not_enabled) "
                                    f"while opening checkout for Application #{app.application_id} "
                                    f"(Permit #{permit_number}). Payment not released; farmer retried."
                                ),
                                ip_address="127.0.0.1",
                                user_agent="FarmPass Seed Engine/2.0",
                                when_performed=attempt_time
                            )

                        if is_paid and not is_otc and random.random() < 0.5:
                            verify_time = payment_time - timedelta(minutes=random.randint(1, 10))
                            AuditTrail.objects.create(
                                who_performed=farmer,
                                target_user=farmer,
                                action_type=AuditTrail.ActionType.UPDATE,
                                what_performed=(
                                    f"[PAYMENT_VERIFY_SUCCESS] - Xendit confirmed payment for "
                                    f"Application #{app.application_id} / Permit #{permit_number}."
                                ),
                                ip_address="127.0.0.1",
                                user_agent="FarmPass Seed Engine/2.0",
                                when_performed=verify_time
                            )

            # Update auto_now timestamps to match the realistic timeline
            final_updated = created_at
            if submitted_at:
                final_updated = submitted_at
                if status in ['OPV_VALIDATED', 'OPV_REJECTED', 'PAYMENT_PENDING', 'RELEASED'] and opv_time:
                    final_updated = opv_time
                    if status == 'RELEASED' and payment_time:
                        final_updated = payment_time

            PermitApplication.objects.filter(pk=app.pk).update(
                status=status,
                created_at=created_at,
                updated_at=final_updated,
                submitted_at=submitted_at
            )

            apps_created += 1

    # Clear cached insights and Django cache so dashboards immediately reflect fresh data
    CachedInsight.objects.all().delete()
    transaction.on_commit(cache.clear)

    # The completion marker commits with the entire seed, never after a partial failure.
    AuditTrail.objects.create(
        who_performed=admin_user,
        action_type=AuditTrail.ActionType.CREATE,
        what_performed=COMPLETION_MARKER,
        user_agent="FarmPass Seed Engine/2.0",
        when_performed=timezone.now(),
    )

    # 6. Summary Report
    print("\n" + "=" * 80)
    print(" SEEDING COMPLETED SUCCESSFULLY!")
    print("=" * 80)
    print_account_summary()
    print(f"  • Total Users:            {User.objects.count()} (Admin, Agri, OPV, Inspectors, Barangay, Farmers)")
    print(f"  • Total Farmer Docs:      {FarmerDocument.objects.count()} KYC items (verified)")
    print(f"  • Total Consent Logs:     {PrivacyConsentLog.objects.count()} DPA 2012 records")
    print(f"  • Total Barangays:        {Barangay.objects.count()}")
    print(f"  • Total Hog Surveys:      {HogSurvey.objects.count()} quarterly records (with contacts)")
    print(f"  • Total Applications:     {PermitApplication.objects.count()}")
    print(f"  • Total App Documents:    {PermitApplicationDocument.objects.count()}")
    print(f"  • Total Submitted Docs:   {SubmittedDocument.objects.count()}")
    print(f"  • Total OCR Results:      {OCRValidationResult.objects.count()}")
    print(f"  • Total OPV Validations:  {OPVValidation.objects.count()}")
    print(f"  • Total Issued Permits:   {IssuedPermit.objects.count()}")
    print(f"  • Total Payments Logged:  {PaymentHistory.objects.count()}")
    print(f"  • Total Inspector Logs:   {InspectorLogs.objects.count()}")
    print(f"  • Total Notifications:    {Notification.objects.count()}")
    print(f"  • Total SMS Logs:         {SMSLog.objects.count()}")
    print(f"  • Total Audit Trails:     {AuditTrail.objects.count()} (with IP, action_type, user_agent)")
    print("=" * 80)


if __name__ == "__main__":
    import django
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.base")
    django.setup()
    run()
