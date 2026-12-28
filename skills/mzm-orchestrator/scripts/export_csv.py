#!/usr/bin/env python3
"""Export MZM opportunities.json (enriched with businesses_base.json) to CSV.

Includes CSV/Excel formula-injection neutralization (CWE-1236) and UTF-8 BOM.
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Any


CSV_COLUMNS = [
    "priority_tier",
    "opportunity_score",
    "business_id",
    "name",
    "primary_category",
    "digital_maturity_score",
    "buying_signal_score",
    "data_confidence",
    "primary_service_name",
    "primary_service_id",
    "secondary_services",
    "primary_bottleneck",
    "quick_win",
    "estimated_impact",
    "niche",
    "niche_type",
    "outreach_angle",
    "contact_window",
    "contact_window_verified",
    "phone_e164",
    "public_email",
    "web_email_detected",
    "website_url",
    "whatsapp_url",
    "social_links",
    "maps_url",
    "address",
    "status",
    "limitations",
    "verify_first_reason",
    "verify_first_source",
    "verify_first_check_url",
    "gold_mine",
    "call_opener",
    "do_not_contact",
    "other_phones",
]

TIER_ORDER = {"A": 0, "B": 1, "C": 2, "unscorable": 3}
FORMULA_PREFIXES = ("=", "+", "-", "@")
CONTROL_PREFIXES = ("\t", "\r", "\n")


def sanitize_csv_cell(value: Any) -> Any:
    """Prevent spreadsheet formula injection by prefixing risky strings with a single quote."""
    if not isinstance(value, str):
        return "" if value is None else value
    if not value:
        return value
    if value.startswith(CONTROL_PREFIXES):
        return f"'{value}"
    stripped = value.lstrip(" \t\r\n\u00a0")
    if stripped.startswith(FORMULA_PREFIXES):
        return f"'{value}"
    return value


def safe_join(value: Any) -> str:
    if isinstance(value, list):
        return "; ".join(str(item) for item in value if item is not None)
    return str(value) if value not in (None, "") else ""


def format_socials(raw_base: Any, raw_web: Any) -> str:
    merged: dict[str, str] = {}
    if isinstance(raw_base, dict):
        for k, v in raw_base.items():
            if v:
                merged[str(k)] = str(v)
    if isinstance(raw_web, dict):
        for k, v in raw_web.items():
            if v and str(k) not in merged:
                merged[str(k)] = str(v)
    return "; ".join(f"{k}:{v}" for k, v in sorted(merged.items()))


def safe_score_sort(value: Any) -> float:
    if isinstance(value, bool) or value in ("", None):
        return -1.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return -1.0


def build_rows(
    opportunities_data: dict[str, Any],
    businesses_data: dict[str, Any] | None = None,
    web_audit_data: dict[str, Any] | None = None,
    do_not_contact: frozenset[str] = frozenset(),
) -> list[dict[str, Any]]:
    biz_map: dict[str, dict[str, Any]] = {}
    if businesses_data:
        for b in businesses_data.get("businesses") or []:
            if isinstance(b, dict) and b.get("business_id"):
                biz_map[str(b["business_id"])] = b

    web_map: dict[str, dict[str, Any]] = {}
    if web_audit_data:
        for r in web_audit_data.get("records") or []:
            if isinstance(r, dict) and r.get("business_id"):
                web_map[str(r["business_id"])] = r

    rows: list[dict[str, Any]] = []
    for rec in opportunities_data.get("records") or []:
        if not isinstance(rec, dict):
            continue
        bid = str(rec.get("business_id") or "")
        biz = biz_map.get(bid, {})
        opted_out = rec.get("do_not_contact") is True or bid in do_not_contact
        if opted_out:
            said_no = "Pidió que no se le contacte." if opportunities_data.get("report_language") == "es" else "Asked not to be contacted."
            rec = {**rec, "gold_mine": None, "call_sheet": None, "verify_first": None, "quick_win": said_no, "outreach_angle": said_no}
        web_sig = (web_map.get(bid, {}).get("signals") or {}) if bid in web_map else {}
        base_email = biz.get("public_email") or ""
        web_email = web_sig.get("public_email_detected") or ""
        effective_whatsapp = biz.get("whatsapp_url") or web_sig.get("whatsapp_url_detected") or ""
        cw = rec.get("contact_window") if isinstance(rec.get("contact_window"), dict) else {}
        cw_label = cw.get("label") or ""
        cw_verified = "true" if cw.get("verified") is True else ("false" if cw else "")
        vf = rec.get("verify_first") if isinstance(rec.get("verify_first"), dict) else {}
        check_url = str(vf.get("check_url") or "")
        if not check_url.lower().startswith(("https://", "http://")):
            check_url = ""
        gm = rec.get("gold_mine") if isinstance(rec.get("gold_mine"), dict) else {}
        gold_mine = "true" if gm.get("is_gold_mine") is True else ("false" if gm else "")
        sheet = rec.get("call_sheet") if isinstance(rec.get("call_sheet"), dict) else {}
        raw_row = {
            "priority_tier": rec.get("priority_tier", ""),
            "opportunity_score": "" if rec.get("opportunity_score") is None else rec.get("opportunity_score"),
            "business_id": bid,
            "name": rec.get("name") or biz.get("name", ""),
            "primary_category": rec.get("primary_category") or biz.get("primary_category", ""),
            "digital_maturity_score": "" if rec.get("digital_maturity_score") is None else rec.get("digital_maturity_score"),
            "buying_signal_score": "" if rec.get("buying_signal_score") is None else rec.get("buying_signal_score"),
            "data_confidence": "" if rec.get("data_confidence") is None else rec.get("data_confidence"),
            "primary_service_name": rec.get("primary_service_name") or "",
            "primary_service_id": rec.get("primary_service_id") or "",
            "secondary_services": safe_join(rec.get("secondary_service_ids")),
            "primary_bottleneck": rec.get("primary_bottleneck") or "",
            "quick_win": rec.get("quick_win") or "",
            "estimated_impact": rec.get("estimated_impact") or "",
            "niche": opportunities_data.get("niche") or "",
            "niche_type": opportunities_data.get("niche_type") or "",
            "outreach_angle": rec.get("outreach_angle") or "",
            "contact_window": cw_label,
            "contact_window_verified": cw_verified,
            "phone_e164": biz.get("phone_e164") or "",
            "public_email": base_email,
            "web_email_detected": web_email,
            "website_url": biz.get("website_url") or "",
            "whatsapp_url": effective_whatsapp,
            "social_links": format_socials(biz.get("social_links_raw"), web_sig.get("social_links_detected")),
            "maps_url": biz.get("maps_url") or "",
            "address": biz.get("address") or "",
            "status": rec.get("status") or "",
            "limitations": safe_join(rec.get("limitations")),
            "verify_first_reason": vf.get("reason") or "",
            "verify_first_source": vf.get("source") or "",
            "verify_first_check_url": check_url,
            "gold_mine": gold_mine,
            "call_opener": sheet.get("opener") or "",
            "do_not_contact": "true" if opted_out else "",
            "other_phones": safe_join(biz.get("other_phones")),
        }
        rows.append({k: sanitize_csv_cell(v) for k, v in raw_row.items()})

    rows.sort(
        key=lambda r: (
            TIER_ORDER.get(str(r["priority_tier"]), 99),
            -safe_score_sort(r["opportunity_score"]),
            0 if r["verify_first_reason"] else 1,
            # Ties keep the order of opportunities.json, which knows what the user sells
        )
    )
    return rows


def export_csv(
    opportunities_path: Path,
    output_path: Path,
    businesses_path: Path | None = None,
    web_audit_path: Path | None = None,
    do_not_contact: frozenset[str] = frozenset(),
) -> int:
    opp_data = json.loads(opportunities_path.read_text(encoding="utf-8"))
    biz_data = (
        json.loads(businesses_path.read_text(encoding="utf-8"))
        if businesses_path and businesses_path.exists()
        else None
    )
    web_data = (
        json.loads(web_audit_path.read_text(encoding="utf-8"))
        if web_audit_path and web_audit_path.exists()
        else None
    )
    rows = build_rows(opp_data, biz_data, web_data, do_not_contact)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    return len(rows)


def main() -> int:
    parser = argparse.ArgumentParser(description="Export MZM opportunities.json to prospects.csv.")
    parser.add_argument("--opportunities", required=True, help="Path to opportunities.json")
    parser.add_argument("--businesses", required=False, help="Optional path to businesses_base.json")
    parser.add_argument("--web-audit", required=False, help="Optional path to web_audit.json")
    parser.add_argument("--do-not-contact", action="append", default=[], help="Business id that asked not to be contacted; repeatable")
    parser.add_argument("--output", required=True, help="Output CSV path")
    args = parser.parse_args()

    count = export_csv(
        opportunities_path=Path(args.opportunities),
        output_path=Path(args.output),
        businesses_path=Path(args.businesses) if args.businesses else None,
        web_audit_path=Path(args.web_audit) if args.web_audit else None,
        do_not_contact=frozenset(args.do_not_contact),
    )
    print(f"Exported {count} prospects to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
