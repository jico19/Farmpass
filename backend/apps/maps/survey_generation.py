"""Reproducible fictional survey histories, never verified municipal statistics."""
import random
from datetime import date, datetime
from zoneinfo import ZoneInfo

from .census import normalize, quarter_end
from .models import HogSurvey
from .herd_simulation import DEFAULT_CONFIG, Farm, month_end


# Research-informed evidence groups (not verified production rankings).
EVIDENCE_GROUPS = {
    "A": {
        "manggalang tulo-tulo", "concepcion pinagbakuran", "mamala i", "morong",
    },
    "B": {
        "antipolo", "balubal", "bucal", "canda", "castanas", "gibanga",
        "lutucan 1", "montecillo", "pili", "talaan aplaya", "tumbaga 1",
    },
    "C": {
        "barangay 1", "barangay 2", "barangay 3", "barangay 4", "barangay 5",
        "barangay 6", "bignay 1", "bignay 2", "concepcion banahaw",
        "concepcion no. 1", "concepcion palasan", "guisguis-san roque",
        "guisguis-talon", "janagdong 1", "janagdong 2", "limbon",
        "lutucan bata", "lutucan malabag", "mamala ii", "manggalang 1",
        "manggalang-bantilan", "manggalang-kiling", "sampaloc 1", "sampaloc 2",
        "sampaloc bogon", "sampaloc santo cristo", "talaanpantoc", "tumbaga 2",
    },
}

# Explicit generation assumptions, not measured rankings. Keys use canonical names.
BASELINE_CAPACITY = 14_000
POPULATION_TARGETS = {
    # Group A — Strong documented hog-raising evidence
    "manggalang tulo-tulo": 1850, "concepcion pinagbakuran": 1700,
    "mamala i": 1550, "morong": 1450,
    # Group B — Historical hog-raising evidence
    "lutucan 1": 1050, "bucal": 820, "canda": 760, "antipolo": 720,
    "balubal": 680, "gibanga": 640, "montecillo": 620, "pili": 600,
    "tumbaga 1": 580, "talaan aplaya": 560, "castanas": 550,
    # Group C — Unverified hog-raising activity (non-zero allowed; some urban 0s)
    "lutucan malabag": 420, "guisguis-san roque": 390, "manggalang 1": 370,
    "concepcion banahaw": 350, "bignay 1": 340, "lutucan bata": 320,
    "guisguis-talon": 310, "manggalang-bantilan": 290, "bignay 2": 270,
    "janagdong 1": 260, "sampaloc 1": 240, "concepcion palasan": 230,
    "manggalang-kiling": 220, "sampaloc 2": 210, "concepcion no. 1": 195,
    "janagdong 2": 185, "mamala ii": 175, "sampaloc bogon": 165,
    "sampaloc santo cristo": 155, "limbon": 140, "talaanpantoc": 120,
    "tumbaga 2": 95, "barangay 1": 70, "barangay 2": 55, "barangay 3": 45,
    "barangay 4": 0, "barangay 5": 30, "barangay 6": 0,
}
ALIASES = {"mamala 1": "mamala i", "mamala 2": "mamala ii",
           "santo cristo": "sampaloc santo cristo", "talaan pantoc": "talaanpantoc"}


def barangay_key(name):
    key = normalize(name)
    return ALIASES.get(key, key)


def reference_date(value=None):
    if value is None:
        return datetime.now(ZoneInfo("Asia/Manila")).date()
    return date.fromisoformat(value) if isinstance(value, str) else value


def allocate(total, weights):
    raw = [total * w / sum(weights) for w in weights]
    counts = [int(n) for n in raw]
    for idx in sorted(range(len(raw)), key=lambda i: raw[i] - counts[i], reverse=True)[:total - sum(counts)]:
        counts[idx] += 1
    return counts


FIRST_NAMES = (
    "Lucio", "Elena", "Nestor", "Marites", "Pedro", "Lourdes", "Renato", "Analyn",
    "Ramon", "Teresita", "Danilo", "Rowena", "Ernesto", "Jocelyn", "Rodrigo", "Corazon",
    "Arnel", "imelda", "Arturo", "Marilyn", "Wilfredo", "Natividad", "Edgardo", "Rosario",
    "Reynaldo", "Evelyn", "Ferdinand", "Ligaya", "Eduardo", "Myrna", "Rolando", "Remedios",
    "Virgilio", "Estrella", "Marcelino", "Aurora", "Crisanto", "Leticia", "Domingo", "Gloria",
)
SURNAMES = (
    "Valdez", "Santos", "Ramos", "Perez", "Torres", "Aquino", "Custodio", "Alcala",
    "Mendoza", "Bautista", "Villanueva", "Reyes", "Cruz", "De Leon", "Castro", "Gonzales",
    "Marquez", "Hernandez", "Garcia", "Navarro", "Salazar", "Manalo", "Ocampo", "Castillo",
    "Soriano", "Magpantay", "Panganiban", "Dimaculangan", "Enriquez", "Dizon", "Evangelista", "Cabrera",
)
SCALE_PROFILES = (
    ("backyard", 0.68, (0.25, 0.70)),
    ("small_commercial", 0.20, (2.2, 4.5)),
    ("medium_commercial", 0.09, (6.0, 11.0)),
    ("large_commercial", 0.03, (15.0, 26.0)),
)


def evidence_group(key):
    for group, keys in EVIDENCE_GROUPS.items():
        if key in keys:
            return group
    return "C"


def _unique_filipino_name(rng, used_names):
    for _ in range(100):
        first = rng.choice(FIRST_NAMES).capitalize()
        surname = rng.choice(SURNAMES)
        candidate = f"{first} {surname}"
        if candidate not in used_names:
            used_names.add(candidate)
            return candidate
    for mid in "ABCDEFGHJKLMNPRSTUVWXYZ":
        first = rng.choice(FIRST_NAMES).capitalize()
        surname = rng.choice(SURNAMES)
        candidate = f"{first} {mid}. {surname}"
        if candidate not in used_names:
            used_names.add(candidate)
            return candidate
    raise RuntimeError("Exhausted unique farmer name combinations.")


def generate_history(barangays, as_of=None, seed=42, config=DEFAULT_CONFIG):
    """Return unsaved quarterly surveys and aggregate monthly flow reports.

    Each farm has its own random stream, independent of input order and horizon.
    Reports stop at the last saved quarter so every closing stock is reviewable.
    """
    as_of = reference_date(as_of)
    barangays = sorted(barangays, key=lambda b: barangay_key(b.name))
    keys = [barangay_key(b.name) for b in barangays]
    if len(keys) != 43 or set(keys) != set(POPULATION_TARGETS):
        raise ValueError("Generation requires all 43 Sariaya barangays with recognized names.")
    dates = [quarter_end(year, q) for year in range(2020, as_of.year + 1)
             for q in range(1, 5) if quarter_end(year, q) <= as_of]
    if not dates:
        raise ValueError("Reference date must be on or after March 31, 2020.")
    last_month = (dates[-1].year - 2020) * 12 + dates[-1].month - 1
    reports = [{"month": month_end(m).isoformat(), **dict.fromkeys(
        ("opening_stock", "births", "purchases", "sales", "deaths", "closing_stock",
         "eligible_finishers", "capacity", "paused_farms", "disrupted_farms"), 0)}
        for m in range(last_month + 1)]
    records = []
    capacities = allocate(BASELINE_CAPACITY, [POPULATION_TARGETS[key] for key in keys])
    used_names = set()
    scale_names, scale_probs, scale_ranges = zip(*SCALE_PROFILES)
    for bg_index, barangay in enumerate(barangays):
        key = barangay_key(barangay.name)
        bg_cap = capacities[bg_index]
        if bg_cap <= 0:
            continue
        roster_rng = random.Random(f"{seed}:roster:{key}")
        group = evidence_group(key)
        if group == "A":
            n_respondents = roster_rng.randint(12, 18)
        elif group == "B":
            n_respondents = roster_rng.randint(6, 10)
        else:
            n_respondents = roster_rng.randint(1, 5)
        n_respondents = min(n_respondents, bg_cap)
        weights = []
        for _ in range(n_respondents):
            idx = roster_rng.choices(range(len(scale_names)), weights=scale_probs, k=1)[0]
            weights.append(roster_rng.uniform(*scale_ranges[idx]))
        herds = allocate(bg_cap, weights)
        for i, herd in enumerate(herds):
            farmer_name = _unique_filipino_name(roster_rng, used_names)
            contact_number = f"09{17 + (bg_index % 3):02d}{bg_index + 1:02d}{i + 1:05d}"
            farm = Farm(herd, i % 3 != 0, random.Random(f"{seed}:{key}:{i}"), config)
            farm.initialize()
            for month, report in enumerate(reports):
                flow = farm.step(month)
                for field in ("opening_stock", "births", "purchases", "sales", "deaths",
                              "closing_stock", "eligible_finishers", "capacity"):
                    report[field] += flow[field]
                report["paused_farms"] += int(flow["paused"] and herd > 0)
                report["disrupted_farms"] += int(flow["disruption_deaths_expected_rate"] > 0 and herd > 0)
                if month % 3 != 2:
                    continue
                values = farm.counts()
                records.append(HogSurvey(
                    barangay=barangay, survey_date=month_end(month),
                    farmer_name=farmer_name,
                    contact_number=contact_number,
                    total_pigs=sum(values.values()), **values,
                ))
    return records, reports


def summarize_generation(records, barangays):
    """Build a validation summary for the latest generated quarter."""
    if not records:
        return {"total_respondents": 0, "zero_barangays": [b.name for b in barangays]}
    latest_date = max(r.survey_date for r in records)
    latest = [r for r in records if r.survey_date == latest_date]
    by_bg = {b.name: {"respondents": 0, "population": 0} for b in barangays}
    categories = dict.fromkeys(HogSurvey.PIG_FIELDS, 0)
    scales = {"backyard": 0, "small_commercial": 0, "medium_commercial": 0, "large_commercial": 0}
    for r in latest:
        entry = by_bg[r.barangay.name]
        entry["respondents"] += 1
        entry["population"] += r.total_pigs
        for field in HogSurvey.PIG_FIELDS:
            categories[field] += getattr(r, field)
        if r.total_pigs <= 20:
            scales["backyard"] += 1
        elif r.total_pigs <= 100:
            scales["small_commercial"] += 1
        elif r.total_pigs <= 300:
            scales["medium_commercial"] += 1
        else:
            scales["large_commercial"] += 1
    total_resp = len(latest)
    backyard_pct = (scales["backyard"] / total_resp * 100) if total_resp else 0.0
    commercial_pct = 100.0 - backyard_pct if total_resp else 0.0
    return {
        "latest_date": latest_date.isoformat(),
        "total_respondents": total_resp,
        "by_barangay": by_bg,
        "zero_barangays": [name for name, stats in by_bg.items() if stats["respondents"] == 0],
        "backyard_pct": round(backyard_pct, 1),
        "commercial_pct": round(commercial_pct, 1),
        "scales": scales,
        "categories": categories,
    }


def generate_surveys(barangays, as_of=None, seed=42):
    """Preserve the public generator contract, returning unsaved survey rows."""
    return generate_history(barangays, as_of, seed)[0]


def script_arguments(args):
    """django_extensions consumes dashed options unless passed using = syntax.

    Accept convenient runscript tokens such as mode=apply and as-of=2026-10-27.
    """
    return ["--replace" if arg == "replace" else "--" + arg
            if arg.split("=", 1)[0] in {"mode", "as-of", "seed", "output"}
            else arg for arg in args]
