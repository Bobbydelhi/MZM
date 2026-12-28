#!/usr/bin/env python3
"""Validate MZM JSON run artifacts against shared Phase 1–4 data contracts."""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path
from typing import Any


ISO_UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$")
ALLOWED_STATUS = {"ok", "partial", "not_found", "blocked", "unavailable", "error"}
ALLOWED_SEVERITIES = {"critical", "high", "medium", "low"}
ALLOWED_TIERS = {"A", "B", "C", "unscorable"}
ALLOWED_IMPACTS = {"high", "medium", "low"}
ALLOWED_SERVICES = {
    "gbp_local_seo",
    "lead_web_conversion",
    "reputation_reviews",
    "paid_ads",
    "social_content",
    "ai_whatsapp_automation",
}
GOLD_MINE_CHECKS = {"strong_score", "confirmed_problem", "fits_offer", "invests", "reachable", "independent"}
ALLOWED_VERIFY_REASONS = {"no_website_listed", "placeholder_website", "domain_not_found", "website_error"}

AUDIT_FILENAMES = {
    "gbp_audit.json": "mzm-02-gbp-audit",
    "web_audit.json": "mzm-03-web-conversion-audit",
    "seo_local_audit.json": "mzm-04-local-seo-audit",
    "reputation_audit.json": "mzm-05-reputation-reviews",
    "social_audit.json": "mzm-06-social-presence",
    "visual_audit.json": "mzm-07-visual-content-audit",
    "paid_media_audit.json": "mzm-08-paid-media-detection",
    "funnel_audit.json": "mzm-09-lead-funnel-followup",
    "automation_audit.json": "mzm-10-ai-automation-opportunities",
    "competitor_benchmark.json": "mzm-11-zone-competitive-benchmark",
}


def is_real_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def is_real_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def validate_businesses_base(data: Any) -> tuple[list[str], set[str], str, str]:
    errors: list[str] = []
    ids: set[str] = set()
    if not isinstance(data, dict):
        return ["businesses_base.json root must be a JSON object"], ids, "", ""
    for key in (
        "module_id",
        "schema_version",
        "zone_id",
        "run_mode",
        "country_code",
        "locale",
        "captured_at",
        "businesses",
        "summary",
    ):
        if key not in data:
            errors.append(f"businesses_base.json missing required key: {key}")
    if data.get("module_id") != "mzm-01-maps-zone-discovery":
        errors.append("businesses_base.json module_id must be 'mzm-01-maps-zone-discovery'")
    if data.get("schema_version") != "1.0":
        errors.append(f"businesses_base.json schema_version must be '1.0', got {data.get('schema_version')!r}")
    if data.get("run_mode") not in ("deep", "quick"):
        errors.append("businesses_base.json run_mode must be 'deep' or 'quick'")
    cap = data.get("captured_at")
    if not isinstance(cap, str) or not ISO_UTC_RE.match(cap):
        errors.append(f"businesses_base.json captured_at must be ISO-8601 UTC (e.g. 2026-01-01T00:00:00Z), got {cap!r}")
    businesses = data.get("businesses")
    if not isinstance(businesses, list):
        errors.append("businesses_base.json 'businesses' must be a list")
        return errors, ids, str(data.get("zone_id", "")), str(data.get("run_mode", ""))
    for idx, biz in enumerate(businesses):
        if not isinstance(biz, dict):
            errors.append(f"businesses[{idx}] must be an object")
            continue
        bid = biz.get("business_id")
        if not bid or not isinstance(bid, str):
            errors.append(f"businesses[{idx}] missing valid string business_id")
            continue
        if bid in ids:
            errors.append(f"Duplicate business_id in businesses_base.json: {bid}")
        ids.add(bid)
        if not biz.get("name"):
            errors.append(f"{bid} missing name")
        conf = biz.get("data_confidence")
        if not is_real_number(conf) or not (0.0 <= conf <= 1.0):
            errors.append(f"{bid} data_confidence must be a number in [0, 1], got {conf!r}")
    summary = data.get("summary")
    if isinstance(summary, dict):
        deduped = summary.get("deduped_count")
        raw_c = summary.get("raw_count")
        disc_c = summary.get("discarded_count")
        if is_real_int(deduped) and deduped != len(businesses):
            errors.append(f"businesses_base.json summary.deduped_count ({deduped}) != len(businesses) ({len(businesses)})")
        if is_real_int(raw_c) and is_real_int(deduped) and is_real_int(disc_c):
            if raw_c != deduped + disc_c:
                errors.append(f"businesses_base.json summary.raw_count ({raw_c}) != deduped_count ({deduped}) + discarded_count ({disc_c})")
    return errors, ids, str(data.get("zone_id", "")), str(data.get("run_mode", ""))


def validate_audit_module(
    filename: str,
    expected_module_id: str,
    data: Any,
    expected_zone_id: str,
    known_business_ids: set[str],
    expected_run_mode: str = "",
) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return [f"{filename} root must be a JSON object"]
    for key in ("module_id", "schema_version", "zone_id", "run_mode", "captured_at", "records", "summary"):
        if key not in data:
            errors.append(f"{filename} missing required key: {key}")
    if data.get("module_id") != expected_module_id:
        errors.append(f"{filename} expected module_id '{expected_module_id}', got '{data.get('module_id')}'")
    if data.get("schema_version") != "1.0":
        errors.append(f"{filename} schema_version must be '1.0', got {data.get('schema_version')!r}")
    if expected_zone_id and data.get("zone_id") != expected_zone_id:
        errors.append(f"{filename} zone_id mismatch: '{data.get('zone_id')}' != '{expected_zone_id}'")
    if data.get("run_mode") not in ("deep", "quick"):
        errors.append(f"{filename} run_mode must be 'deep' or 'quick'")
    elif expected_run_mode and data.get("run_mode") != expected_run_mode:
        errors.append(f"{filename} run_mode mismatch: '{data.get('run_mode')}' != '{expected_run_mode}'")
    cap = data.get("captured_at")
    if not isinstance(cap, str) or not ISO_UTC_RE.match(cap):
        errors.append(f"{filename} captured_at must be ISO-8601 UTC, got {cap!r}")
    records = data.get("records")
    if not isinstance(records, list):
        errors.append(f"{filename} 'records' must be a list")
        return errors

    seen: set[str] = set()
    status_counts = {s: 0 for s in ALLOWED_STATUS}
    for idx, rec in enumerate(records):
        if not isinstance(rec, dict):
            errors.append(f"{filename} records[{idx}] must be an object")
            continue
        bid = rec.get("business_id")
        if not bid or not isinstance(bid, str):
            errors.append(f"{filename} records[{idx}] missing business_id")
            continue
        if bid in seen:
            errors.append(f"{filename} duplicate record for business_id {bid}")
        seen.add(bid)
        if known_business_ids and bid not in known_business_ids:
            errors.append(f"{filename} unknown business_id {bid} not in businesses_base.json")
        status = rec.get("status")
        if status not in ALLOWED_STATUS:
            errors.append(f"{filename} {bid} invalid status: {status}")
        else:
            status_counts[status] += 1
        score = rec.get("score")
        if status in ("blocked", "unavailable", "error"):
            if score is not None:
                errors.append(f"{filename} {bid} must have score=null when status='{status}'")
        elif score is not None and (not is_real_int(score) or not (0 <= score <= 100)):
            errors.append(f"{filename} {bid} score must be an integer in [0, 100], got {score!r}")
        conf = rec.get("confidence")
        if not is_real_number(conf) or not (0.0 <= conf <= 1.0):
            errors.append(f"{filename} {bid} confidence must be a number in [0, 1], got {conf!r}")

        ev_list = rec.get("evidence") or []
        ev_ids = {ev.get("evidence_id") for ev in ev_list if isinstance(ev, dict) and ev.get("evidence_id")}
        for gap in rec.get("gaps") or []:
            if not isinstance(gap, dict):
                errors.append(f"{filename} {bid} gap entry must be an object")
                continue
            if gap.get("severity") not in ALLOWED_SEVERITIES:
                errors.append(f"{filename} {bid} invalid gap severity: {gap.get('severity')}")
            ev_ref = gap.get("evidence_ref")
            if status in ("ok", "partial"):
                if not ev_ref:
                    errors.append(f"{filename} {bid} gap '{gap.get('gap_id')}' missing evidence_ref")
                elif ev_ref not in ev_ids:
                    errors.append(f"{filename} {bid} gap '{gap.get('gap_id')}' references unknown evidence_id '{ev_ref}'")

    errors.extend(validate_holidays(data.get("upcoming_holidays")))

    summary = data.get("summary")
    if isinstance(summary, dict):
        if "total_businesses" in summary and summary["total_businesses"] != len(records):
            errors.append(f"{filename} summary.total_businesses ({summary['total_businesses']}) != len(records) ({len(records)})")
        for st_key in ALLOWED_STATUS:
            if st_key in summary and summary[st_key] != status_counts[st_key]:
                errors.append(f"{filename} summary.{st_key} ({summary[st_key]}) != counted ({status_counts[st_key]})")
    return errors


def is_iso_date(value: Any) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def validate_holidays(holidays: Any) -> list[str]:
    """Check the optional upcoming_holidays list; older runs simply do not carry it."""
    if holidays is None:
        return []
    ok = isinstance(holidays, list) and all(
        isinstance(h, dict)
        and is_iso_date(h.get("date"))
        and isinstance(h.get("name"), str)
        and isinstance(h.get("local_name"), str)
        and isinstance(h.get("nationwide"), bool)
        for h in holidays
    )
    return [] if ok else ["opportunities.json upcoming_holidays must list objects with date, name, local_name and nationwide"]


def validate_verify_first(bid: str, rec: dict[str, Any]) -> list[str]:
    """Check the optional verify_first object; older runs simply do not carry it."""
    vf = rec.get("verify_first")
    if vf is None:
        return []
    prefix = f"opportunities.json {bid} verify_first"
    if not isinstance(vf, dict):
        return [f"{prefix} must be an object"]
    errors: list[str] = []
    if rec.get("priority_tier") != "unscorable":
        errors.append(f"{prefix} is only valid when priority_tier='unscorable'")
    if vf.get("reason") not in ALLOWED_VERIFY_REASONS:
        errors.append(f"{prefix}.reason is invalid: {vf.get('reason')!r}")
    for key in ("source", "next_step"):
        if not isinstance(vf.get(key), str) or not vf[key].strip():
            errors.append(f"{prefix}.{key} must be a non-empty string")
    url = vf.get("check_url")
    if not isinstance(url, str) or not re.match(r"^https?://[^\s/]+", url, flags=re.IGNORECASE):
        errors.append(f"{prefix}.check_url must be an http(s) URL, got {url!r}")
    copy = vf.get("archived_copy")
    if copy is not None:
        if not isinstance(copy, dict) or not str(copy.get("url")).startswith("https://web.archive.org/") or not is_iso_date(copy.get("date")):
            errors.append(f"{prefix}.archived_copy must have a date and an https://web.archive.org/ url")
    return errors


def validate_gold_mine(bid: str, rec: dict[str, Any]) -> list[str]:
    """A Gold Mine needs a score and six checks answered yes; older runs do not carry the field."""
    gm = rec.get("gold_mine")
    if gm is None:
        return []
    prefix = f"opportunities.json {bid} gold_mine"
    if not isinstance(gm, dict) or not isinstance(gm.get("checks"), list):
        return [f"{prefix} must be an object with a checks list"]
    errors: list[str] = []
    if rec.get("priority_tier") == "unscorable":
        errors.append(f"{prefix} is not valid when priority_tier='unscorable'")
    checks = [c for c in gm["checks"] if isinstance(c, dict)]
    if len(gm["checks"]) != 6 or sorted(str(c.get("id")) for c in checks) != sorted(GOLD_MINE_CHECKS):
        errors.append(f"{prefix}.checks must contain each of: {', '.join(sorted(GOLD_MINE_CHECKS))}")
    for c in checks:
        if c.get("result") not in ("yes", "no", "unknown"):
            errors.append(f"{prefix}.{c.get('id')} result is invalid: {c.get('result')!r}")
        if not isinstance(c.get("evidence"), str) or not c["evidence"].strip():
            errors.append(f"{prefix}.{c.get('id')} needs evidence")
    if gm.get("is_gold_mine") is not (bool(checks) and all(c.get("result") == "yes" for c in checks)):
        errors.append(f"{prefix}.is_gold_mine must be true only when every check is 'yes'")
    sheet = rec.get("call_sheet")
    gift = rec.get("gift_page")
    if gift is not None and not (isinstance(gift, str) and re.fullmatch(r"gifts/[a-z0-9_-]+\.html", gift)):
        errors.append(f"opportunities.json {bid} gift_page must be a gifts/<name>.html path, got {gift!r}")
    if isinstance(sheet, dict):
        confirmed = any(c.get("id") == "confirmed_problem" and c.get("result") == "yes" for c in checks)
        if sheet.get("based_on_finding") is not confirmed:
            errors.append(f"opportunities.json {bid} call_sheet.based_on_finding must match the confirmed_problem check")
    elif sheet is not None:
        errors.append(f"opportunities.json {bid} call_sheet must be an object")
    return errors


def validate_do_not_contact(bid: str, rec: dict[str, Any]) -> list[str]:
    """A business that said no carries the mark and nothing that invites to contact it."""
    if "do_not_contact" not in rec:
        return []
    prefix = f"opportunities.json {bid} do_not_contact"
    if rec["do_not_contact"] is not True:
        return [f"{prefix} must be true or absent, got {rec['do_not_contact']!r}"]
    extra = [k for k in ("gold_mine", "call_sheet", "gift_page", "verify_first") if rec.get(k) is not None]
    return [f"{prefix} does not allow {', '.join(extra)}"] if extra else []


def validate_opportunities(
    data: Any,
    expected_zone_id: str,
    known_business_ids: set[str],
    expected_run_mode: str = "",
) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return ["opportunities.json root must be a JSON object"]
    for key in (
        "module_id",
        "schema_version",
        "zone_id",
        "run_mode",
        "report_language",
        "captured_at",
        "records",
        "summary",
    ):
        if key not in data:
            errors.append(f"opportunities.json missing required key: {key}")
    if data.get("module_id") != "mzm-12-diagnosis-offer-scoring":
        errors.append("opportunities.json module_id must be 'mzm-12-diagnosis-offer-scoring'")
    if data.get("schema_version") != "1.0":
        errors.append(f"opportunities.json schema_version must be '1.0', got {data.get('schema_version')!r}")
    if data.get("report_language") not in ("en", "es"):
        errors.append("opportunities.json report_language must be 'en' or 'es'")
    if "niche_type" in data and data.get("niche_type") not in ("tech", "non_tech", "general"):
        errors.append(f"opportunities.json invalid niche_type: {data.get('niche_type')!r}")
    if expected_zone_id and data.get("zone_id") != expected_zone_id:
        errors.append(f"opportunities.json zone_id mismatch: '{data.get('zone_id')}' != '{expected_zone_id}'")
    if expected_run_mode and data.get("run_mode") != expected_run_mode:
        errors.append(f"opportunities.json run_mode mismatch: '{data.get('run_mode')}' != '{expected_run_mode}'")
    cap = data.get("captured_at")
    if not isinstance(cap, str) or not ISO_UTC_RE.match(cap):
        errors.append(f"opportunities.json captured_at must be ISO-8601 UTC, got {cap!r}")

    records = data.get("records")
    if not isinstance(records, list):
        return errors + ["opportunities.json 'records' must be a list"]

    seen: set[str] = set()
    tier_counts = {"A": 0, "B": 0, "C": 0, "unscorable": 0}
    for idx, rec in enumerate(records):
        if not isinstance(rec, dict):
            errors.append(f"opportunities.json records[{idx}] must be an object")
            continue
        bid = rec.get("business_id")
        if not bid or not isinstance(bid, str):
            errors.append(f"opportunities.json records[{idx}] missing business_id")
            continue
        if bid in seen:
            errors.append(f"opportunities.json duplicate record for business_id {bid}")
        seen.add(bid)
        if known_business_ids and bid not in known_business_ids:
            errors.append(f"opportunities.json unknown business_id {bid}")

        for req in ("name", "primary_category", "primary_bottleneck", "quick_win", "outreach_angle"):
            if not rec.get(req):
                errors.append(f"opportunities.json {bid} missing required field '{req}'")
        if rec.get("estimated_impact") not in ALLOWED_IMPACTS:
            errors.append(f"opportunities.json {bid} invalid estimated_impact: {rec.get('estimated_impact')!r}")
        if rec.get("status") not in ALLOWED_STATUS:
            errors.append(f"opportunities.json {bid} invalid status: {rec.get('status')!r}")

        tier = rec.get("priority_tier")
        if tier not in ALLOWED_TIERS:
            errors.append(f"opportunities.json {bid} invalid priority_tier: {tier!r}")
        else:
            tier_counts[tier] += 1

        opp = rec.get("opportunity_score")
        if tier == "unscorable" or rec.get("status") in ("blocked", "unavailable", "error"):
            if opp is not None:
                errors.append(f"opportunities.json {bid} must have opportunity_score=null when tier='unscorable' or non-verified status")
        elif not is_real_int(opp) or not (0 <= opp <= 100):
            errors.append(f"opportunities.json {bid} opportunity_score must be an integer in [0, 100], got {opp!r}")

        for score_field in ("digital_maturity_score", "buying_signal_score"):
            sval = rec.get(score_field)
            if sval is not None and (not is_real_int(sval) or not (0 <= sval <= 100)):
                errors.append(f"opportunities.json {bid} {score_field} must be null or integer in [0, 100], got {sval!r}")

        conf = rec.get("data_confidence")
        if not is_real_number(conf) or not (0.0 <= conf <= 1.0):
            errors.append(f"opportunities.json {bid} data_confidence must be in [0, 1], got {conf!r}")

        cw = rec.get("contact_window")
        if cw is not None:
            if not isinstance(cw, dict):
                errors.append(f"opportunities.json {bid} contact_window must be an object")
            else:
                if not isinstance(cw.get("label"), str) or not cw.get("label", "").strip():
                    errors.append(f"opportunities.json {bid} contact_window.label must be a non-empty string")
                if not isinstance(cw.get("verified"), bool):
                    errors.append(f"opportunities.json {bid} contact_window.verified must be a boolean")
                if "source_note" in cw and not isinstance(cw.get("source_note"), str):
                    errors.append(f"opportunities.json {bid} contact_window.source_note must be a string")
                if "hours_raw" in cw and cw.get("hours_raw") is not None and not isinstance(cw.get("hours_raw"), str):
                    errors.append(f"opportunities.json {bid} contact_window.hours_raw must be a string or null")

        errors.extend(validate_verify_first(bid, rec))
        errors.extend(validate_gold_mine(bid, rec))
        errors.extend(validate_do_not_contact(bid, rec))

        psid = rec.get("primary_service_id")
        if psid is not None and psid not in ALLOWED_SERVICES:
            errors.append(f"opportunities.json {bid} unknown primary_service_id: {psid}")
        sids = rec.get("secondary_service_ids") or []
        if not isinstance(sids, list):
            errors.append(f"opportunities.json {bid} secondary_service_ids must be a list")
        else:
            if len(sids) > 2:
                errors.append(f"opportunities.json {bid} secondary_service_ids exceeds maxItems=2")
            if len(set(sids)) != len(sids):
                errors.append(f"opportunities.json {bid} secondary_service_ids contains duplicates")
            if psid is not None and psid in sids:
                errors.append(f"opportunities.json {bid} primary_service_id '{psid}' repeated in secondary_service_ids")
            for sid in sids:
                if sid not in ALLOWED_SERVICES:
                    errors.append(f"opportunities.json {bid} unknown secondary_service_id: {sid}")

    summary = data.get("summary")
    if isinstance(summary, dict):
        if "total_businesses" in summary and summary["total_businesses"] != len(records):
            errors.append(f"opportunities.json summary.total_businesses ({summary['total_businesses']}) != len(records) ({len(records)})")
        for key, tier_key in (("tier_a", "A"), ("tier_b", "B"), ("tier_c", "C"), ("unscorable", "unscorable")):
            if key in summary and summary[key] != tier_counts[tier_key]:
                errors.append(f"opportunities.json summary.{key} ({summary[key]}) != counted ({tier_counts[tier_key]})")
        vf_count = sum(1 for r in records if isinstance(r, dict) and r.get("verify_first") is not None)
        if summary.get("verify_first") is not None and summary["verify_first"] != vf_count:
            errors.append(f"opportunities.json summary.verify_first ({summary['verify_first']}) != counted ({vf_count})")
        gm_count = sum(
            1 for r in records if isinstance(r, dict) and isinstance(r.get("gold_mine"), dict) and r["gold_mine"].get("is_gold_mine") is True
        )
        if summary.get("gold_mines") is not None and summary["gold_mines"] != gm_count:
            errors.append(f"opportunities.json summary.gold_mines ({summary['gold_mines']}) != counted ({gm_count})")
    return errors


def load_json_safe(path: Path) -> tuple[Any | None, str | None]:
    try:
        return json.loads(path.read_text(encoding="utf-8")), None
    except (OSError, json.JSONDecodeError) as exc:
        return None, f"Failed to parse {path.name}: {exc}"


def validate_html_report(html_path: Path) -> list[str]:
    """Verify report.html is self-contained and free of injected scripts or dangerous href schemes."""
    errors: list[str] = []
    try:
        html = html_path.read_text(encoding="utf-8")
    except OSError as exc:
        return [f"Failed to read report.html: {exc}"]
    if not html.lstrip().lower().startswith("<!doctype html>"):
        errors.append("report.html must start with <!DOCTYPE html>")
    if 'id="tracker"' not in html:
        errors.append("report.html missing tracker table (#tracker)")
    script_tags = re.findall(r"<script\b[^>]*>", html, flags=re.IGNORECASE)
    if len(script_tags) > 1:
        errors.append(f"report.html contains {len(script_tags)} <script> tags (expected <= 1; possible XSS injection)")
    if re.search(r"<script\b[^>]*\bsrc\s*=", html, flags=re.IGNORECASE):
        errors.append("report.html must be self-contained without external <script src=...>")
    if re.search(r'<link\b[^>]*\bhref\s*=\s*["\']https?://', html, flags=re.IGNORECASE):
        errors.append("report.html must be self-contained without external stylesheet links")
    if re.search(r'\bhref\s*=\s*["\']\s*(?:javascript|data):', html, flags=re.IGNORECASE):
        errors.append("report.html contains forbidden javascript: or data: href")
    return errors


def validate_paid_ads_guard(
    opp_data: Any,
    web_data: Any | None,
    rep_data: Any | None,
) -> list[str]:
    """Enforce hard rule: paid_ads must never rank #1 without a verified healthy website and healthy reputation."""
    if not isinstance(opp_data, dict):
        return []
    web_by_id = {
        str(r.get("business_id")): r
        for r in (web_data.get("records") or [] if isinstance(web_data, dict) else [])
        if isinstance(r, dict) and r.get("business_id")
    }
    rep_by_id = {
        str(r.get("business_id")): r
        for r in (rep_data.get("records") or [] if isinstance(rep_data, dict) else [])
        if isinstance(r, dict) and r.get("business_id")
    }
    errors: list[str] = []
    for rec in opp_data.get("records") or []:
        if not isinstance(rec, dict) or rec.get("primary_service_id") != "paid_ads":
            continue
        bid = str(rec.get("business_id") or "")
        w = web_by_id.get(bid)
        if w is not None:
            w_status = w.get("status")
            w_score = w.get("score")
            if w_status in ("not_found", "blocked", "unavailable", "error") or not is_real_int(w_score) or w_score < 55:
                errors.append(
                    f"opportunities.json {bid} violates anti-paid_ads #1 rule (web status={w_status!r}, score={w_score!r})"
                )
        r = rep_by_id.get(bid)
        if r is not None:
            r_status = r.get("status")
            r_score = r.get("score")
            has_crit = any(
                isinstance(g, dict) and g.get("severity") == "critical"
                for g in (r.get("gaps") or [])
            )
            if r_status in ("blocked", "unavailable", "error") or has_crit or not is_real_int(r_score) or r_score < 45:
                errors.append(
                    f"opportunities.json {bid} violates anti-paid_ads #1 rule (reputation status={r_status!r}, score={r_score!r})"
                )
    return errors


def validate_run_dir(run_dir: Path) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    base_path = run_dir / "businesses_base.json"
    if not base_path.exists():
        return [f"Missing required Phase 1 file: {base_path}"], warnings

    base_data, err = load_json_safe(base_path)
    if err:
        return [err], warnings
    base_errors, known_ids, zone_id, run_mode = validate_businesses_base(base_data)
    errors.extend(base_errors)

    present_audits = 0
    loaded_audits: dict[str, Any] = {}
    for filename, module_id in AUDIT_FILENAMES.items():
        fpath = run_dir / filename
        if not fpath.exists():
            warnings.append(f"Audit artifact not yet present: {filename}")
            continue
        present_audits += 1
        data, load_err = load_json_safe(fpath)
        if load_err:
            errors.append(load_err)
            continue
        loaded_audits[filename] = data
        errors.extend(validate_audit_module(filename, module_id, data, zone_id, known_ids, run_mode))

    opp_path = run_dir / "opportunities.json"
    if opp_path.exists():
        opp_data, opp_err = load_json_safe(opp_path)
        if opp_err:
            errors.append(opp_err)
        else:
            errors.extend(validate_opportunities(opp_data, zone_id, known_ids, run_mode))
            for rec in opp_data.get("records") or []:
                gift = rec.get("gift_page") if isinstance(rec, dict) else None
                if isinstance(gift, str) and re.fullmatch(r"gifts/[a-z0-9_-]+\.html", gift) and not (run_dir / gift).is_file():
                    warnings.append(f"{gift} is listed in opportunities.json but is not in the run folder")
            errors.extend(
                validate_paid_ads_guard(
                    opp_data,
                    loaded_audits.get("web_audit.json"),
                    loaded_audits.get("reputation_audit.json"),
                )
            )
    elif present_audits == len(AUDIT_FILENAMES):
        warnings.append("All audit artifacts present, but opportunities.json is missing.")

    html_path = run_dir / "report.html"
    if html_path.exists():
        errors.extend(validate_html_report(html_path))

    return errors, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate an MZM run directory.")
    parser.add_argument("--run-dir", required=True, help="Path to runs/<zone_id>/<date>")
    parser.add_argument("--strict", action="store_true", help="Fail on warnings too")
    args = parser.parse_args()

    errors, warnings = validate_run_dir(Path(args.run_dir))
    for w in warnings:
        print(f"WARN: {w}")
    for e in errors:
        print(f"ERROR: {e}", file=sys.stderr)
    if errors or (args.strict and warnings):
        return 1
    print("OK: MZM run validation passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
