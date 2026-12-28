#!/usr/bin/env python3
"""Deduplicate raw Phase 1 place records into MZM businesses_base.json.

Pure Python 3 standard library implementation so it runs in any environment
without external dependencies.
"""

from __future__ import annotations

import argparse
import difflib
import itertools
import json
import math
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse


# Calling code -> ISO countries that use it (ITU-T E.164 assignments)
CALLING_CODE_COUNTRIES = {
    "1": "US CA PR DO JM TT BS BB AG AI VG VI KY BM GD TC MS MP GU AS SX LC DM VC KN",
    "7": "RU KZ",
    "20": "EG",
    "27": "ZA",
    "30": "GR",
    "31": "NL",
    "32": "BE",
    "33": "FR",
    "34": "ES",
    "36": "HU",
    "39": "IT VA",
    "40": "RO",
    "41": "CH",
    "43": "AT",
    "44": "GB GG IM JE",
    "45": "DK",
    "46": "SE",
    "47": "NO SJ",
    "48": "PL",
    "49": "DE",
    "51": "PE",
    "52": "MX",
    "53": "CU",
    "54": "AR",
    "55": "BR",
    "56": "CL",
    "57": "CO",
    "58": "VE",
    "60": "MY",
    "61": "AU CX CC",
    "62": "ID",
    "63": "PH",
    "64": "NZ",
    "65": "SG",
    "66": "TH",
    "81": "JP",
    "82": "KR",
    "84": "VN",
    "86": "CN",
    "90": "TR",
    "91": "IN",
    "92": "PK",
    "93": "AF",
    "94": "LK",
    "95": "MM",
    "98": "IR",
    "211": "SS",
    "212": "MA EH",
    "213": "DZ",
    "216": "TN",
    "218": "LY",
    "220": "GM",
    "221": "SN",
    "222": "MR",
    "223": "ML",
    "224": "GN",
    "225": "CI",
    "226": "BF",
    "227": "NE",
    "228": "TG",
    "229": "BJ",
    "230": "MU",
    "231": "LR",
    "232": "SL",
    "233": "GH",
    "234": "NG",
    "235": "TD",
    "236": "CF",
    "237": "CM",
    "238": "CV",
    "239": "ST",
    "240": "GQ",
    "241": "GA",
    "242": "CG",
    "243": "CD",
    "244": "AO",
    "245": "GW",
    "246": "IO",
    "248": "SC",
    "249": "SD",
    "250": "RW",
    "251": "ET",
    "252": "SO",
    "253": "DJ",
    "254": "KE",
    "255": "TZ",
    "256": "UG",
    "257": "BI",
    "258": "MZ",
    "260": "ZM",
    "261": "MG",
    "262": "RE YT",
    "263": "ZW",
    "264": "NA",
    "265": "MW",
    "266": "LS",
    "267": "BW",
    "268": "SZ",
    "269": "KM",
    "290": "SH",
    "291": "ER",
    "297": "AW",
    "298": "FO",
    "299": "GL",
    "350": "GI",
    "351": "PT",
    "352": "LU",
    "353": "IE",
    "354": "IS",
    "355": "AL",
    "356": "MT",
    "357": "CY",
    "358": "FI AX",
    "359": "BG",
    "370": "LT",
    "371": "LV",
    "372": "EE",
    "373": "MD",
    "374": "AM",
    "375": "BY",
    "376": "AD",
    "377": "MC",
    "378": "SM",
    "380": "UA",
    "381": "RS",
    "382": "ME",
    "383": "XK",
    "385": "HR",
    "386": "SI",
    "387": "BA",
    "389": "MK",
    "420": "CZ",
    "421": "SK",
    "423": "LI",
    "500": "FK",
    "501": "BZ",
    "502": "GT",
    "503": "SV",
    "504": "HN",
    "505": "NI",
    "506": "CR",
    "507": "PA",
    "508": "PM",
    "509": "HT",
    "590": "GP BL MF",
    "591": "BO",
    "592": "GY",
    "593": "EC",
    "594": "GF",
    "595": "PY",
    "596": "MQ",
    "597": "SR",
    "598": "UY",
    "599": "CW BQ",
    "670": "TL",
    "672": "NF",
    "673": "BN",
    "674": "NR",
    "675": "PG",
    "676": "TO",
    "677": "SB",
    "678": "VU",
    "679": "FJ",
    "680": "PW",
    "681": "WF",
    "682": "CK",
    "683": "NU",
    "685": "WS",
    "686": "KI",
    "687": "NC",
    "688": "TV",
    "689": "PF",
    "690": "TK",
    "691": "FM",
    "692": "MH",
    "850": "KP",
    "852": "HK",
    "853": "MO",
    "855": "KH",
    "856": "LA",
    "880": "BD",
    "886": "TW",
    "960": "MV",
    "961": "LB",
    "962": "JO",
    "963": "SY",
    "964": "IQ",
    "965": "KW",
    "966": "SA",
    "967": "YE",
    "968": "OM",
    "970": "PS",
    "971": "AE",
    "972": "IL",
    "973": "BH",
    "974": "QA",
    "975": "BT",
    "976": "MN",
    "977": "NP",
    "992": "TJ",
    "993": "TM",
    "994": "AZ",
    "995": "GE",
    "996": "KG",
    "998": "UZ",
}
DEFAULT_CALLING_CODES = {
    country: code for code, countries in CALLING_CODE_COUNTRIES.items() for country in countries.split()
}

# The leading zero belongs to the number and is also dialled from abroad
KEEPS_LEADING_ZERO = {"IT", "VA", "SM", "CI", "CG", "BJ", "GA"}

# Prefix dialled only inside the country, where it is not "0"
NATIONAL_PREFIXES = {"HU": "06", "BY": "80", "RU": "8", "KZ": "8"}

# Digits after the calling code, for countries where every full number has the same length. A listed
# number of any other length cannot be dialled: it lacks the area code or has a typo.
NATIONAL_LENGTHS = {
    "34": 9,
    "52": 10,
    "57": 10,
    "1": 10,
    "33": 9,
    "351": 9,
    "30": 10,
    "31": 9,
    "45": 8,
    "48": 9,
    "212": 9,
    "216": 8,
    "420": 9,
}

TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "gclid",
    "fbclid",
    "msclkid",
    "ref",
}

# Kept synchronized with src/auditors/website-auditor.ts SHARED_SOCIAL_HOSTS
SHARED_SOCIAL_HOSTS = (
    "instagram.com",
    "facebook.com",
    "fb.com",
    "linktr.ee",
    "linkin.bio",
    "beacons.ai",
    "carrd.co",
    "taplink.cc",
    "tiktok.com",
    "twitter.com",
    "x.com",
    "youtube.com",
    "youtu.be",
    "linkedin.com",
    "t.me",
    "google.com",
    "maps.google.com",
    "business.site",
    "wa.me",
    "whatsapp.com",
)


# Booking/directory platforms host many unrelated businesses under one domain, so the
# domain never identifies a business (their website URL is still audited normally)
MULTI_TENANT_HOSTS = (
    "booking.com",
    "booksy.com",
    "calendly.com",
    "doctoralia.es",
    "eltenedor.es",
    "fresha.com",
    "glovoapp.com",
    "just-eat.es",
    "opentable.com",
    "opentable.es",
    "paginasamarillas.es",
    "thefork.com",
    "thefork.es",
    "topdoctors.es",
    "treatwell.co.uk",
    "treatwell.es",
    "tripadvisor.com",
    "tripadvisor.es",
    "ubereats.com",
    "yelp.com",
    "yelp.es",
)


def is_shared_host(host: str) -> bool:
    clean = host.lower().removeprefix("www.")
    return any(clean == s or clean.endswith(f".{s}") for s in SHARED_SOCIAL_HOSTS + MULTI_TENANT_HOSTS)


def normalize_text(value: str | None) -> str:
    if not value or not isinstance(value, str):
        return ""
    decomposed = unicodedata.normalize("NFD", value.lower())
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    cleaned = re.sub(r"[^\w\s]|_", " ", stripped)
    return re.sub(r"\s+", " ", cleaned).strip()


def _phone_parts(field: str) -> list[str]:
    """Split a field that lists several numbers, but not one number written with separators."""
    parts = [field]
    for separator in (r"[;|\n]", r"[,/]|\s[-\u2013]\s|\s(?:y|et|and|ou|or|o)\s"):
        split: list[str] = []
        for part in parts:
            pieces = re.split(separator, part, flags=re.IGNORECASE)
            complete = all(len(re.sub(r"\D", "", p)) >= 7 for p in pieces)
            if complete or separator.startswith("[;"):
                split.extend(pieces)
            elif len(re.sub(r"\D", "", pieces[0])) >= 9 and all(len(re.sub(r"\D", "", p)) <= 4 for p in pieces[1:]):
                split.append(pieces[0])  # "910111222, 223": the rest are other endings
            else:
                split.append(part)
        parts = split
    return parts


def normalize_phones(raw: Any, country_code: str = "") -> list[str]:
    """Every complete number in the field, or list of fields, as E.164 and without repeats."""
    fields = raw if isinstance(raw, list) else [raw]
    # Arabic and other digits count as digits
    fields = ["".join(str(unicodedata.decimal(c, c)) for c in f) for f in fields if isinstance(f, str)]
    numbers = [_to_e164(part, country_code) for f in fields if isinstance(f, str) for part in _phone_parts(f)]
    return list(dict.fromkeys(n for n in numbers if n))


def normalize_phone(raw_phone: Any, country_code: str = "") -> str | None:
    """First complete number in the field, or None."""
    return next(iter(normalize_phones(raw_phone, country_code)), None)


def _to_e164(part: str, country_code: str) -> str | None:
    country = country_code.upper()
    cc = DEFAULT_CALLING_CODES.get(country)
    # Strip trailing extensions (e.g. "ext. 123", "x45")
    text = re.split(r"(?:\bext\.?|\bextension|(?<![a-z])x)\s*\d+$", part.strip(), flags=re.IGNORECASE)[0].strip()
    # "(+34) 910...": the number starts at the plus sign
    text = re.sub(r"^\D*(?=\+)", "", text)
    # "+44 (0)20 ...": the bracketed trunk zero is never dialled after the country code
    if text.startswith(("+", "00")):
        text = text.replace("(0)", "")
    digits = re.sub(r"\D", "", text)
    # Mexican mobiles were dialled with 044 or 045 until 2019
    if country == "MX" and re.fullmatch(r"04[45]\d{10}", digits):
        digits = digits[3:]
    if not 7 <= len(digits) <= 15:
        return None

    # No calling code starts with 0, so "+0523..." is a national number with a stray plus
    if digits.startswith("00"):
        full = digits[2:]
    elif text.startswith("+") and not digits.startswith("0"):
        full = digits
    elif cc is None:
        return None
    else:
        length = NATIONAL_LENGTHS.get(cc, 9)
        has_cc = digits.startswith(cc) and len(digits) >= len(cc) + length
        full = digits if has_cc else cc + _without_trunk_prefix(digits, country)

    if cc and full.startswith(cc):
        national = _without_trunk_prefix(full[len(cc) :], country, only_zero=True)
        # Argentine mobiles are dialled "011 15-2345-6789" at home and "+54 9 11 2345-6789" from abroad
        local_mobile = re.fullmatch(r"(?=\d{12}$)(\d{2,4})15(\d{6,8})", national) if cc == "54" else None
        if local_mobile:
            national = f"9{local_mobile.group(1)}{local_mobile.group(2)}"
        old_mexican_mobile = cc == "52" and len(national) == 11 and national.startswith("1")
        if len(national) != NATIONAL_LENGTHS.get(cc, len(national)) and not old_mexican_mobile:
            # "24210 91245-6" is a range of lines: the first one is complete
            in_range = re.fullmatch(r"(.*\d{4})-\d{1,2}", text)
            return _to_e164(in_range.group(1), country_code) if in_range else None
        full = cc + national
    return f"+{full}" if 7 <= len(full) <= 15 and not full.startswith("0") else None


def _without_trunk_prefix(national: str, country: str, only_zero: bool = False) -> str:
    """Remove what is dialled only inside the country, such as the 0 of 0523 48 17 60 in Morocco."""
    if country in KEEPS_LEADING_ZERO:
        return national
    prefix = "0" if only_zero else NATIONAL_PREFIXES.get(country, "0")
    is_trunk = national.startswith(prefix) and len(national) >= (11 if prefix[0] == "8" else 8)
    return national[len(prefix) :] if is_trunk else national


def normalize_url(raw_url: Any) -> tuple[str | None, str, bool]:
    """Return (clean_url, identity_domain_key, had_utm_params)."""
    if raw_url is None or not isinstance(raw_url, str):
        return None, "", False
    # OSM separates multiple values with ";": keep the first URL
    url = re.split(r"\s*;\s*(?=https?://|www\.)", raw_url.strip(), maxsplit=1, flags=re.IGNORECASE)[0].strip()
    # "htttps://", "http://https;//", "http://://": a mistyped scheme must not read as "no website"
    typo = re.match(r"^(?:h+t+p+(s?)[:;/]\W*/\W*){1,2}(?=\w)", url, flags=re.IGNORECASE)
    if typo and not re.match(r"^https?://(?!h+t+p+s?[:;])\w", url, flags=re.IGNORECASE):
        url = f"http{typo.group(1).lower()}://{url[typo.end():]}"
    if not url:
        return None, "", False
    scheme_match = re.match(r"^([a-zA-Z][a-zA-Z0-9+.-]*):", url)
    if scheme_match and scheme_match.group(1).lower() not in ("http", "https"):
        return None, "", False
    if url.startswith("//"):
        url = f"https:{url}"
    elif not scheme_match:
        url = f"https://{url}"

    try:
        parsed = urlparse(url)
        if parsed.scheme.lower() not in ("http", "https"):
            return None, "", False
        host = (parsed.hostname or "").lower().removeprefix("www.")
        if not host or "." not in host:
            return None, "", False
        raw_port = parsed.port
    except ValueError:
        return None, "", False
    port = f":{raw_port}" if raw_port and raw_port not in (80, 443) else ""

    pairs = parse_qsl(parsed.query, keep_blank_values=False)
    had_utm = any(k.lower().startswith("utm_") for k, _ in pairs)
    filtered_query = [(k, v) for k, v in pairs if k.lower() not in TRACKING_PARAMS]
    path = parsed.path.rstrip("/")
    clean = urlunparse(
        (
            parsed.scheme.lower(),
            f"{host}{port}",
            path,
            "",
            urlencode(filtered_query),
            "",
        )
    )
    domain_key = "" if is_shared_host(host) else host
    return clean, domain_key, had_utm


def normalize_email(raw_email: Any) -> str | None:
    """First well-formed address in the field, or None."""
    if not isinstance(raw_email, str):
        return None
    for part in re.split(r"[;,]", raw_email.lower()):
        email = part.strip().removeprefix("mailto:").rstrip(".")
        if re.fullmatch(r"[^@\s<>\"]+@[^@\s<>\"]+\.[^\W\d]{2,}", email):
            return email
    return None


def haversine_m(
    lat1: float | None,
    lng1: float | None,
    lat2: float | None,
    lng2: float | None,
) -> float | None:
    if None in (lat1, lng1, lat2, lng2):
        return None
    r = 6_371_000.0
    p1 = math.radians(float(lat1))
    p2 = math.radians(float(lat2))
    dp = math.radians(float(lat2) - float(lat1))
    dl = math.radians(float(lng2) - float(lng1))
    a = min(
        1.0,
        max(
            0.0,
            math.sin(dp / 2) ** 2
            + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2,
        ),
    )
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _comparable_name(name: str) -> str:
    """Drop "The" and conjunctions, so "The Fox & Hen" and "Fox and Hen" compare as equal."""
    text = normalize_text(name).removeprefix("the ")
    return " ".join(w for w in text.split() if w not in ("and", "y", "et", "und")) or text


def name_similarity(name_a: str, name_b: str) -> float:
    na = _comparable_name(name_a)
    nb = _comparable_name(name_b)
    if not na or not nb:
        return 0.0
    return difflib.SequenceMatcher(None, na, nb).ratio()


def safe_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        num = float(val)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def safe_int(val: Any) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        return int(val)
    except (TypeError, ValueError, OverflowError):
        return None


def record_completeness(rec: dict[str, Any]) -> int:
    fields = [
        "place_id",
        "name",
        "primary_category",
        "address",
        "lat",
        "lng",
        "phone_e164",
        "public_email",
        "website_url",
        "maps_url",
        "whatsapp_url",
        "opening_hours",
    ]
    score = 0
    for f in fields:
        val = rec.get(f)
        if val not in (None, "", [], {}):
            score += 1
    if rec.get("secondary_categories"):
        score += 1
    if rec.get("social_links_raw"):
        score += 1
    return score


def merge_records(base: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    if record_completeness(incoming) > record_completeness(base):
        merged = dict(incoming)
        other = base
    else:
        merged = dict(base)
        other = incoming

    for key, val in other.items():
        if key in (
            "sources",
            "secondary_categories",
            "social_links_raw",
            "is_chain_suspected",
            "business_status",
            "maps_url_is_synthetic",
            "website_has_utm_raw",
            "data_confidence",
        ):
            continue
        if merged.get(key) in (None, "", [], {}) and val not in (None, "", [], {}):
            merged[key] = val
    if merged.get("primary_category") == "unknown" and other.get("primary_category"):
        merged["primary_category"] = other["primary_category"]

    merged["secondary_categories"] = sorted(
        set(base.get("secondary_categories") or [])
        | set(incoming.get("secondary_categories") or [])
    )
    merged["sources"] = sorted(
        set(base.get("sources") or []) | set(incoming.get("sources") or [])
    )
    socials = dict(other.get("social_links_raw") or {})
    socials.update(merged.get("social_links_raw") or {})
    merged["social_links_raw"] = socials
    merged["is_chain_suspected"] = bool(
        base.get("is_chain_suspected") or incoming.get("is_chain_suspected")
    )
    all_phones = [p for r in (merged, base, incoming) for p in [r.get("phone_e164"), *(r.get("other_phones") or [])] if p]
    other_phones = [p for p in dict.fromkeys(all_phones) if p != merged.get("phone_e164")]
    if other_phones:
        merged["other_phones"] = other_phones
    # Prefer verified non-synthetic maps URL
    if base.get("maps_url") and not base.get("maps_url_is_synthetic"):
        merged["maps_url"] = base["maps_url"]
        merged["maps_url_is_synthetic"] = False
    elif incoming.get("maps_url") and not incoming.get("maps_url_is_synthetic"):
        merged["maps_url"] = incoming["maps_url"]
        merged["maps_url_is_synthetic"] = False
    else:
        merged["maps_url_is_synthetic"] = bool(
            base.get("maps_url_is_synthetic", False) and incoming.get("maps_url_is_synthetic", False)
        )
    # Preserve UTM signal if either raw record carried UTM parameters
    utm_vals = [v for v in (base.get("website_has_utm_raw"), incoming.get("website_has_utm_raw")) if v is not None]
    merged["website_has_utm_raw"] = any(utm_vals) if utm_vals else None
    # Preserve closed status if either record flags closure
    statuses = [str(base.get("business_status") or "OPERATIONAL").upper(), str(incoming.get("business_status") or "OPERATIONAL").upper()]
    if any("PERMANENT" in s for s in statuses):
        merged["business_status"] = "CLOSED_PERMANENTLY"
    elif any("TEMPORAR" in s for s in statuses):
        merged["business_status"] = "CLOSED_TEMPORARILY"
    else:
        merged["business_status"] = statuses[0]

    confs = [c for c in (safe_float(base.get("data_confidence")), safe_float(incoming.get("data_confidence"))) if c is not None]
    if confs:
        merged["data_confidence"] = max(confs)
    return merged


def normalize_raw_record(raw: dict[str, Any], country_code: str) -> dict[str, Any]:
    website_url, domain_key, had_utm = normalize_url(raw.get("website_url") or raw.get("website"))
    maps_url, _, _ = normalize_url(raw.get("maps_url"))
    source_val = raw.get("source")
    raw_sources = raw.get("sources") if isinstance(raw.get("sources"), list) else []
    sources = [str(s) for s in raw_sources if s]
    if source_val and str(source_val) not in sources:
        sources.append(str(source_val))
    if not sources:
        sources = ["unknown"]

    secondary = raw.get("secondary_categories") or []
    if isinstance(secondary, str):
        secondary = [c.strip() for c in secondary.split(",") if c.strip()]
    elif not isinstance(secondary, list):
        secondary = []

    raw_hours = raw.get("opening_hours")
    if isinstance(raw_hours, dict):
        opening_hours: dict[str, Any] = raw_hours
    elif isinstance(raw_hours, str) and raw_hours.strip():
        opening_hours = {"raw": raw_hours.strip()}
    else:
        opening_hours = {}

    raw_socials = raw.get("social_links_raw")
    social_links = {str(k): str(v) for k, v in raw_socials.items() if v} if isinstance(raw_socials, dict) else {}

    def clean_str(v: Any) -> str:
        return v.strip() if isinstance(v, str) else ""

    others = raw.get("other_phones")
    listed = [raw.get("phone_e164"), raw.get("phone"), *(others if isinstance(others, list) else [others])]
    phones = normalize_phones(listed, country_code)
    raw_has_utm = raw.get("website_has_utm_raw")
    website_has_utm_raw: bool | None = (
        bool(raw_has_utm) if isinstance(raw_has_utm, bool) else (had_utm if website_url else None)
    )

    return {
        "place_id": clean_str(raw.get("place_id")) or None,
        "name": clean_str(raw.get("name")),
        "primary_category": clean_str(raw.get("primary_category") or raw.get("category")) or "unknown",
        "secondary_categories": sorted(set(str(c).strip() for c in secondary if str(c).strip())),
        "address": clean_str(raw.get("address")) or None,
        "lat": safe_float(raw.get("lat")),
        "lng": safe_float(raw.get("lng")),
        "phone_e164": phones[0] if phones else None,
        **({"other_phones": phones[1:]} if len(phones) > 1 else {}),
        "public_email": normalize_email(raw.get("public_email") or raw.get("email")),
        "website_url": website_url,
        "website_has_utm_raw": website_has_utm_raw,
        "domain_key": domain_key,
        "maps_url": maps_url,
        "maps_url_is_synthetic": bool(raw.get("maps_url_is_synthetic", False)),
        "whatsapp_url": clean_str(raw.get("whatsapp_url")) or None,
        "social_links_raw": social_links,
        "opening_hours": opening_hours,
        "price_level": raw.get("price_level"),
        "rating_raw": safe_float(raw.get("rating_raw") if raw.get("rating_raw") is not None else raw.get("rating")),
        "review_count_raw": safe_int(
            raw.get("review_count_raw")
            if raw.get("review_count_raw") is not None
            else raw.get("review_count")
        ),
        "business_status": (clean_str(raw.get("business_status")) or "OPERATIONAL").upper(),
        "is_chain_suspected": bool(raw.get("is_chain_suspected", False)),
        "sources": sorted(set(sources)),
    }


VENUE_PREFIX_RE = re.compile(
    r"^(?:hotel|hostal|apartamentos?|apartahotel|restaurante|restaurant|bar|cafe|cafeteria|"
    r"cerveceria|taberna|clinica|centro|salon|estudio|taller|despacho|la|el|los|las|the)\s+",
    re.IGNORECASE,
)


def strip_venue_prefixes(name: str) -> str:
    core = normalize_text(name)
    for _ in range(2):
        updated = VENUE_PREFIX_RE.sub("", core).strip()
        if updated == core or len(updated) < 4:
            break
        core = updated
    return core


# Words that say only what a business is, in the languages discovery searches, plus fillers. A name
# made of nothing else ("Dentiste", "Clínica Dental") does not identify a business.
GENERIC_NAME_WORDS = set(
    """
    a au aux chez d da das de del der des di do dos du e el en et i il l la las le les lo los o of the und y and
    abogado abogados advogado advogados attorney attorneys avocat avocats avvocato lawyer lawyers law firm notaire
    notaria notario notary solicitor solicitors rechtsanwalt cabinet bureau despacho office oficina studio estudio
    asesoria gestoria accountant accountants comptable contable architect architecte arquitecto agence agencia agency
    immobiliere immobilier inmobiliaria imobiliaria assurance assurances insurance seguros voyage voyages viajes travel
    bakery boulangerie panaderia padaria patisserie pasteleria backerei butcher boucherie carniceria
    bar bistro brasserie cafe cafes cafeteria coffee pub restaurant restaurants restaurante restaurantes ristorante
    pizzeria snack fast food takeaway comida rapida hotel hoteles hostal hostel motel pension riad guest house
    beauty beaute belleza beleza estetica esthetique institut instituto salon salones salao spa nails unas
    barber barberia barbershop coiffeur coiffeuse coiffure friseur hair hairdresser hairdressers peluqueria
    car auto autos automobile automovil garage mechanic mecanicien mecanico mecanica mecanique repair taller talleres
    center centre centro clinic clinica clinicas clinique consulta consultation consultorio medical medicale medico
    medica medecin medecins doctor doctors docteur doctora physician generaliste arzt praxis
    dental dentaire dentaires dentist dentista dentistas dentiste dentistes odontologia odontologico odontologica
    ortodoncia orthodontist orthodontiste chirurgien cirujano cirujanos zahnarzt surgery practice
    fisio fisioterapia fisioterapeuta kine kinesitherapeute kinesitherapie physio physiotherapie physiotherapist
    physiotherapy psychologist psychologue psicologo psicologa psicologia podologo podologia osteopathe osteopata
    farmacia farmacias pharmacie pharmacies pharmacy apotheke chemist drugstore optica optician opticien optique
    veterinaire veterinaria veterinario veterinary vet clothes boutique tienda magasin shop store moda ropa
    fleuriste florist floristeria librairie libreria bookshop electrician electricien electricista plombier plumber
    fontanero serrurier locksmith cerrajeria supermarket supermarche supermercado epicerie grocery laundry laverie
    lavanderia pressing tintoreria gym gimnasio fitness sport photographe photographer fotografo photo traiteur
    """.split()
) | {normalize_text(w) for w in ("صيدلية", "مقهى", "مطعم", "فندق", "عيادة", "طبيب", "أسنان", "الأسنان", "محامي", "محام", "مخبزة", "حلاق", "歯科", "薬局", "レストラン", "カフェ", "ホテル")}


def is_generic_name(name: str | None) -> bool:
    words = normalize_text(name).split()
    return bool(words) and all(w in GENERIC_NAME_WORDS for w in words)


def _phones(record: dict[str, Any]) -> set[str]:
    return {p for p in [record.get("phone_e164"), *(record.get("other_phones") or [])] if p}


def _different_street_address(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Both have a street address and neither is a shorter version of the other."""
    street_a, street_b = (normalize_text((r.get("address") or "").split(",")[0]) for r in (a, b))
    if not (re.search(r"[^\W\d]", street_a) and re.search(r"[^\W\d]", street_b)):
        return False
    return f" {street_a} " not in f" {street_b} " and f" {street_b} " not in f" {street_a} "


def _separate_pages(a: dict[str, Any], b: dict[str, Any], sim: float) -> bool:
    """Two names with a page each on one domain: hotels of a group, or shops of a mall's website."""
    path_a, path_b = (urlparse(r.get("website_url") or "").path for r in (a, b))
    if not path_a or not path_b or path_a == path_b or sim >= 0.88:
        return False
    core_a, core_b = (f" {strip_venue_prefixes(r.get('name', ''))} " for r in (a, b))
    return core_a not in core_b and core_b not in core_a


def _same_proper_name(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Equal but for a typo or a venue word: "Dr Alami" and "Dr Alaoui", or "Clinic 1" and "Clinic 2", are not."""
    core_a, core_b = (strip_venue_prefixes(_comparable_name(r.get("name", ""))) for r in (a, b))
    if core_a.replace(" ", "") == core_b.replace(" ", ""):
        return True
    words = list(itertools.zip_longest(core_a.split(), core_b.split(), fillvalue=""))
    # In a short word one letter makes another name: "Maria" and "Marta", "A. Benali" and "B. Benali"
    return all(
        a == b or (min(len(a), len(b)) >= 8 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.9) for a, b in words
    )


def is_duplicate(a: dict[str, Any], b: dict[str, Any]) -> tuple[bool, str]:
    if a.get("place_id") and b.get("place_id") and a["place_id"] == b["place_id"]:
        return True, "duplicate_place_id"
    sim = name_similarity(a.get("name", ""), b.get("name", ""))
    dist = haversine_m(a.get("lat"), a.get("lng"), b.get("lat"), b.get("lng"))

    phones_a, phones_b = _phones(a), _phones(b)
    share_phone = bool(phones_a & phones_b)
    different_phones = bool(phones_a and phones_b) and not share_phone
    generic_names = [is_generic_name(r.get("name")) for r in (a, b)]
    # Three surgeries called just "Dentiste" can share a street, or even a building
    if all(generic_names) and (different_phones or (not share_phone and _different_street_address(a, b))):
        return False, ""

    # Two practices in one building: each has its own number, so only the same name joins them
    if different_phones and not _same_proper_name(a, b):
        return False, ""

    # Require name similarity OR geographic proximity for shared phone numbers
    # so different branches/chains sharing a central line are never wrongly merged
    if share_phone:
        if sim >= 0.72 or (dist is not None and dist <= 250):
            return True, "duplicate_phone"

    if a.get("domain_key") and b.get("domain_key") and a["domain_key"] == b["domain_key"]:
        if (dist is not None and dist <= 200 and not _separate_pages(a, b, sim)) or (dist is None and sim >= 0.92):
            return True, "duplicate_domain_location"

    # One place mapped twice (as a point and as a building) is a few metres apart
    max_dist = 25 if different_phones or any(generic_names) else 120
    if sim >= 0.88 and dist is not None and dist <= max_dist:
        return True, "duplicate_name_geo"

    # Merge typos/prefix variants within 60m in the same (or missing) category
    # e.g. "Tornaviento" vs "Hotel Tornavinto" (0.97 core sim, 34m)
    # without merging distinct nearby venues like "Mirlo Boutique Urban" vs "Mirlo Boutique Puerto" (0.77).
    if dist is not None and dist <= min(60, max_dist):
        cat_a = normalize_text(a.get("primary_category", ""))
        cat_b = normalize_text(b.get("primary_category", ""))
        same_or_empty_cat = not cat_a or not cat_b or cat_a == "unknown" or cat_b == "unknown" or cat_a == cat_b
        if same_or_empty_cat:
            core_a = strip_venue_prefixes(a.get("name", ""))
            core_b = strip_venue_prefixes(b.get("name", ""))
            if core_a and core_b and len(core_a) >= 5 and len(core_b) >= 5:
                core_sim = difflib.SequenceMatcher(None, core_a, core_b).ratio()
                if core_sim >= 0.88:
                    return True, "duplicate_name_prefix_geo"
    return False, ""


def deduplicate_records(
    raw_records: list[dict[str, Any]],
    zone_id: str,
    country_code: str,
    locale: str,
    run_mode: str = "deep",
    include_closed: bool = False,
) -> tuple[dict[str, Any], dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    discarded: list[dict[str, Any]] = []

    for raw in raw_records:
        if not isinstance(raw, dict):
            discarded.append({"raw": str(raw)[:200], "reason": "non_object_record"})
            continue
        norm = normalize_raw_record(raw, country_code)
        if not norm["name"]:
            discarded.append({"raw": raw, "reason": "missing_name"})
            continue
        if not include_closed and norm["business_status"] in (
            "CLOSED_PERMANENTLY",
            "PERMANENTLY_CLOSED",
        ):
            discarded.append({"name": norm["name"], "place_id": norm["place_id"], "reason": "closed_permanently"})
            continue

        matched_idx = None
        match_reason = ""
        for idx, existing in enumerate(kept):
            dup, reason = is_duplicate(existing, norm)
            if dup:
                matched_idx = idx
                match_reason = reason
                break

        if matched_idx is not None:
            kept[matched_idx] = merge_records(kept[matched_idx], norm)
            discarded.append(
                {
                    "name": norm["name"],
                    "place_id": norm["place_id"],
                    "reason": match_reason,
                }
            )
        else:
            kept.append(norm)

    # Detect suspected chains by repeated normalized name
    name_counts: dict[str, int] = {}
    for rec in kept:
        key = normalize_text(rec["name"])
        name_counts[key] = name_counts.get(key, 0) + 1

    businesses: list[dict[str, Any]] = []
    for idx, rec in enumerate(kept, start=1):
        rec.pop("domain_key", None)
        if name_counts.get(normalize_text(rec["name"]), 0) >= 3:
            rec["is_chain_suspected"] = True
        completeness = record_completeness(rec)
        confidence = round(min(1.0, max(0.35, completeness / 14.0)), 2)
        businesses.append({"business_id": f"bzm_{idx:04d}", **rec, "data_confidence": confidence})

    captured_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    base_payload = {
        "module_id": "mzm-01-maps-zone-discovery",
        "schema_version": "1.0",
        "zone_id": zone_id,
        "run_mode": run_mode,
        "country_code": country_code.upper(),
        "locale": locale,
        "captured_at": captured_at,
        "businesses": businesses,
        "summary": {
            "raw_count": len(raw_records),
            "deduped_count": len(businesses),
            "discarded_count": len(discarded),
            "warnings": [],
        },
    }
    discarded_payload = {
        "zone_id": zone_id,
        "captured_at": captured_at,
        "discarded_count": len(discarded),
        "items": discarded,
    }
    return base_payload, discarded_payload


def load_raw_records(path: Path) -> list[dict[str, Any]]:
    if path.suffix.lower() == ".jsonl":
        items: list[dict[str, Any]] = []
        with path.open("r", encoding="utf-8") as fh:
            for line_no, raw_line in enumerate(fh, start=1):
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    items.append(json.loads(line))
                except json.JSONDecodeError as exc:
                    raise ValueError(f"Invalid JSON on line {line_no} of {path}: {exc}") from exc
        return items

    text = path.read_text(encoding="utf-8").strip()
    if not text:
        return []
    data = json.loads(text)
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("records"), list):
        return data["records"]
    if isinstance(data, dict) and isinstance(data.get("businesses"), list):
        return data["businesses"]
    raise ValueError(f"Unsupported input format in {path}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Deduplicate raw MZM Phase 1 places.")
    parser.add_argument("--input", required=True, help="Path to raw_places.jsonl or JSON array")
    parser.add_argument("--zone-id", required=True, help="Zone slug (e.g., es-chamberi-madrid)")
    parser.add_argument("--country-code", required=True, help="ISO 2-letter country code")
    parser.add_argument("--locale", required=True, help="Search locale (e.g., es-ES)")
    parser.add_argument("--run-mode", choices=["deep", "quick"], default="deep")
    parser.add_argument("--include-closed", action="store_true")
    parser.add_argument("--out-dir", required=True, help="Output directory for JSON artifacts")
    args = parser.parse_args()

    raw_records = load_raw_records(Path(args.input))
    base_payload, discarded_payload = deduplicate_records(
        raw_records=raw_records,
        zone_id=args.zone_id,
        country_code=args.country_code,
        locale=args.locale,
        run_mode=args.run_mode,
        include_closed=args.include_closed,
    )
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Pull coverage metadata automatically when extraction_log.json exists
    log_path = out_dir / "extraction_log.json"
    if log_path.exists():
        try:
            log = json.loads(log_path.read_text(encoding="utf-8"))
            for src_key, dst_key in (
                ("cells_planned", "grid_cells_planned"),
                ("cells_completed", "grid_cells_completed"),
                ("coverage_pct", "coverage_pct"),
            ):
                if src_key in log:
                    base_payload["summary"][dst_key] = log[src_key]
            for key in ("failed_categories", "fallback_categories"):
                if log.get(key):
                    base_payload["summary"][key] = log[key]
        except (OSError, json.JSONDecodeError):
            pass

    (out_dir / "businesses_base.json").write_text(
        json.dumps(base_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (out_dir / "discarded.json").write_text(
        json.dumps(discarded_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(
        f"Deduplicated {base_payload['summary']['raw_count']} raw records -> "
        f"{base_payload['summary']['deduped_count']} unique businesses "
        f"({base_payload['summary']['discarded_count']} discarded)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
