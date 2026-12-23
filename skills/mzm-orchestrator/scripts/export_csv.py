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
    "outreach_angle_es",
    "phone_e164",
    "public_email",
    "website_url",
    "whatsapp_url",
    "maps_url",
    "address",
    "status",
    "limitations",
]

TIER_ORDER = {"A": 0, "B": 1, "C": 2, "unscorable": 3}
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: Any) -> Any:
    """Prevent spreadsheet formula injection by prefixing risky strings with a single quote."""
    if not isinstance(value, str):
        return "" if value is None else value
    if not value:
        return value
    stripped = value.lstrip(" ")
    if stripped.startswith(FORMULA_PREFIXES):
        return f"'{value}"
    return value


def safe_join(value: Any) -> str:
    if isinstance(value, list):
        return "; ".join(str(item) for item in value if item is not None)
    return str(value) if value not in (None, "") else ""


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
) -> list[dict[str, Any]]:
    biz_map: dict[str, dict[str, Any]] = {}
    if businesses_data:
        for b in businesses_data.get("businesses") or []:
            if isinstance(b, dict) and b.get("business_id"):
                biz_map[str(b["business_id"])] = b

    rows: list[dict[str, Any]] = []
    for rec in opportunities_data.get("records") or []:
        if not isinstance(rec, dict):
            continue
        bid = str(rec.get("business_id") or "")
        biz = biz_map.get(bid, {})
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
            "outreach_angle_es": rec.get("outreach_angle_es") or "",
            "phone_e164": biz.get("phone_e164") or "",
            "public_email": biz.get("public_email") or "",
            "website_url": biz.get("website_url") or "",
            "whatsapp_url": biz.get("whatsapp_url") or "",
            "maps_url": biz.get("maps_url") or "",
            "address": biz.get("address") or "",
            "status": rec.get("status") or "",
            "limitations": safe_join(rec.get("limitations")),
        }
        rows.append({k: sanitize_csv_cell(v) for k, v in raw_row.items()})

    rows.sort(
        key=lambda r: (
            TIER_ORDER.get(str(r["priority_tier"]), 99),
            -safe_score_sort(r["opportunity_score"]),
            str(r["name"]).lower(),
        )
    )
    return rows


def export_csv(
    opportunities_path: Path,
    output_path: Path,
    businesses_path: Path | None = None,
) -> int:
    opp_data = json.loads(opportunities_path.read_text(encoding="utf-8"))
    biz_data = (
        json.loads(businesses_path.read_text(encoding="utf-8"))
        if businesses_path and businesses_path.exists()
        else None
    )
    rows = build_rows(opp_data, biz_data)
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
    parser.add_argument("--output", required=True, help="Output CSV path")
    args = parser.parse_args()

    count = export_csv(
        opportunities_path=Path(args.opportunities),
        output_path=Path(args.output),
        businesses_path=Path(args.businesses) if args.businesses else None,
    )
    print(f"Exported {count} prospects to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
