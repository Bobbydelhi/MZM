#!/usr/bin/env python3
"""Unit tests for MZM Python scripts (including security & regression tests)."""

from __future__ import annotations

import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "skills" / "mzm-orchestrator" / "scripts"
sys.path.insert(0, str(SCRIPTS_DIR))

import dedupe_businesses  # noqa: E402
import export_csv  # noqa: E402
import validate_run  # noqa: E402
import validate_skills  # noqa: E402


class TestMzmScripts(unittest.TestCase):
    def test_deduplicate_merges_overlaps_preserves_utm_and_avoids_false_phone_merge(self) -> None:
        raw = [
            {
                "place_id": "ChIJ_1",
                "name": "Sol Dental Clinic",
                "category": "dental_clinic",
                "phone": "910 111 222",
                "website": "https://www.clinicadentalsol.es/?utm_source=gmb",
                "opening_hours": "Mo-Fr 09:00-18:00",
                "lat": 40.431,
                "lng": -3.703,
                "source": "places_api",
            },
            {
                "place_id": "ChIJ_1",
                "name": "Sol Dental Clìnic",
                "category": "dental_clinic",
                "public_email": "INFO@CLINICADENTALSOL.ES",
                "whatsapp_url": "https://wa.me/34600111222",
                "lat": 40.431,
                "lng": -3.703,
                "source": "web_search_fallback",
            },
            {
                "place_id": "ChIJ_2",
                "name": "Closed Clinic",
                "business_status": "CLOSED_PERMANENTLY",
            },
            {
                "name": "North Dental Studio",
                "phone": "+34910333444",
                "website": "https://estudiopnorte.es",
                "lat": 40.435,
                "lng": -3.701,
                "source": "web_search_fallback",
            },
            {
                "name": "North Dental Studio S.L.",
                "phone": "910333444",
                "lat": 40.4351,
                "lng": -3.7011,
                "source": "directory_fallback",
            },
            # Different businesses sharing central toll-free phone MUST NOT merge
            {
                "name": "Center Optics",
                "phone": "+34900123456",
                "lat": 40.41,
                "lng": -3.70,
                "source": "test",
            },
            {
                "name": "Valley Physio",
                "phone": "+34900123456",
                "lat": 41.39,
                "lng": 2.17,
                "source": "test",
            },
        ]
        base, discarded = dedupe_businesses.deduplicate_records(
            raw_records=raw,
            zone_id="es-chamberi-madrid",
            country_code="ES",
            locale="es-ES",
            run_mode="deep",
        )
        self.assertEqual(base["summary"]["raw_count"], 7)
        self.assertEqual(base["summary"]["deduped_count"], 4)
        self.assertEqual(discarded["discarded_count"], 3)

        first = base["businesses"][0]
        self.assertEqual(first["business_id"], "bzm_0001")
        self.assertEqual(first["phone_e164"], "+34910111222")
        self.assertEqual(first["public_email"], "info@clinicadentalsol.es")
        self.assertEqual(first["website_url"], "https://clinicadentalsol.es")
        self.assertEqual(first["website_has_utm_raw"], True)
        self.assertEqual(first["opening_hours"], {"raw": "Mo-Fr 09:00-18:00"})
        self.assertEqual(first["sources"], ["places_api", "web_search_fallback"])

        # NFD accent normalization check
        self.assertEqual(dedupe_businesses.normalize_text("Clínica"), dedupe_businesses.normalize_text("Clinica"))
        # Subdomain shared host check
        _, dom_key, _ = dedupe_businesses.normalize_url("https://m.facebook.com/clinica")
        self.assertEqual(dom_key, "")
        # US phone starting with 1-234... shouldn't drop country code
        self.assertEqual(dedupe_businesses.normalize_phone("123-456-7890", "US"), "+11234567890")
        # Bad scheme & malformed port/IPv6 rejected cleanly (no ValueError crash)
        clean_bad, _, _ = dedupe_businesses.normalize_url("javascript:alert(1)")
        self.assertIsNone(clean_bad)
        self.assertEqual(dedupe_businesses.normalize_url("https://example.com:abc"), (None, "", False))
        self.assertEqual(dedupe_businesses.normalize_url("https://[bad-ipv6"), (None, "", False))
        # Non-Latin name similarity & antipodal haversine safety
        self.assertEqual(dedupe_businesses.name_similarity("渋谷カフェ", "渋谷カフェ"), 1.0)
        self.assertIsNotNone(dedupe_businesses.haversine_m(0.0, 0.0, 0.0, 180.0))

        errors, ids, zone_id, _ = validate_run.validate_businesses_base(base)
        self.assertEqual(errors, [])
        self.assertEqual(ids, {"bzm_0001", "bzm_0002", "bzm_0003", "bzm_0004"})
        self.assertEqual(zone_id, "es-chamberi-madrid")

    def test_validate_run_and_export_csv_security(self) -> None:
        self.assertEqual(export_csv.sanitize_csv_cell("\tfoo"), "'\tfoo")
        self.assertEqual(export_csv.sanitize_csv_cell("\r\nbar"), "'\r\nbar")
        self.assertEqual(export_csv.sanitize_csv_cell("  \u00a0=1+1"), "'  \u00a0=1+1")
        self.assertEqual(export_csv.sanitize_csv_cell("+34910111222"), "'+34910111222")
        self.assertEqual(export_csv.sanitize_csv_cell("Normal Name"), "Normal Name")
        with tempfile.TemporaryDirectory() as tmp:
            bad_html = Path(tmp) / "bad.html"
            bad_html.write_text(
                '<!DOCTYPE html><table id="tracker"></table><a href="javascript:alert(1)">x</a><script></script><script src="https://evil.example/x.js"></script>',
                encoding="utf-8",
            )
            html_errs = validate_run.validate_html_report(bad_html)
            self.assertGreaterEqual(len(html_errs), 3)
            good_html = Path(tmp) / "good.html"
            good_html.write_text('<!DOCTYPE html><table id="tracker"></table><script>/* ok */</script>', encoding="utf-8")
            self.assertEqual(validate_run.validate_html_report(good_html), [])
            # Cross-artifact anti-paid_ads #1 guard
            bad_paid_errs = validate_run.validate_paid_ads_guard(
                {"records": [{"business_id": "bzm_1", "primary_service_id": "paid_ads"}]},
                {"records": [{"business_id": "bzm_1", "status": "not_found", "score": 0}]},
                {"records": [{"business_id": "bzm_1", "status": "unavailable", "score": None, "gaps": []}]},
            )
            self.assertEqual(len(bad_paid_errs), 2)
            ok_paid_errs = validate_run.validate_paid_ads_guard(
                {"records": [{"business_id": "bzm_1", "primary_service_id": "paid_ads"}]},
                {"records": [{"business_id": "bzm_1", "status": "ok", "score": 78}]},
                {"records": [{"business_id": "bzm_1", "status": "ok", "score": 82, "gaps": []}]},
            )
            self.assertEqual(ok_paid_errs, [])
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp)
            base = {
                "module_id": "mzm-01-maps-zone-discovery",
                "schema_version": "1.0",
                "zone_id": "es-chamberi-madrid",
                "run_mode": "deep",
                "country_code": "ES",
                "locale": "es-ES",
                "captured_at": "2026-12-23T16:50:00Z",
                "businesses": [
                    {
                        "business_id": "bzm_0001",
                        "name": "=CMD|' /C calc'!A0",
                        "primary_category": "dental_clinic",
                        "phone_e164": "+34910111222",
                        "public_email": "info@clinicadentalsol.es",
                        "website_url": "https://clinicadentalsol.es",
                        "maps_url": "https://maps.google.com/?cid=1",
                        "address": "Calle Sol 10, Madrid",
                        "data_confidence": 0.9,
                    }
                ],
                "summary": {"raw_count": 1, "deduped_count": 1, "discarded_count": 0},
            }
            audit_02 = {
                "module_id": "mzm-02-gbp-audit",
                "schema_version": "1.0",
                "zone_id": "es-chamberi-madrid",
                "run_mode": "deep",
                "captured_at": "2026-12-23T16:52:00Z",
                "records": [
                    {
                        "business_id": "bzm_0001",
                        "status": "ok",
                        "score": 55,
                        "confidence": 0.85,
                        "signals": {"has_secondary_categories": False},
                        "gaps": [
                            {
                                "gap_id": "missing_secondary_categories",
                                "severity": "medium",
                                "summary": "Only primary category populated",
                                "evidence_ref": "ev_1",
                            }
                        ],
                        "evidence": [{"evidence_id": "ev_1", "source": "web_search_fallback", "observed_at": "2026-12-23T16:52:00Z"}],
                    }
                ],
                "summary": {"total_businesses": 1, "ok": 1},
            }
            opp = {
                "module_id": "mzm-12-diagnosis-offer-scoring",
                "schema_version": "1.0",
                "zone_id": "es-chamberi-madrid",
                "run_mode": "deep",
                "report_language": "en",
                "niche": "NFC review cards",
                "niche_type": "non_tech",
                "captured_at": "2026-12-23T17:00:00Z",
                "records": [
                    {
                        "business_id": "bzm_0001",
                        "name": "=CMD|' /C calc'!A0",
                        "primary_category": "dental_clinic",
                        "status": "ok",
                        "opportunity_score": 86,
                        "priority_tier": "A",
                        "digital_maturity_score": 52,
                        "buying_signal_score": 80,
                        "data_confidence": 0.88,
                        "primary_bottleneck": "No online booking or direct WhatsApp CTA",
                        "primary_service_id": "lead_web_conversion",
                        "primary_service_name": "Lead-Capture Website Build or Upgrade",
                        "secondary_service_ids": ["ai_whatsapp_automation", "gbp_local_seo"],
                        "quick_win": "Add WhatsApp CTA and GBP secondary categories",
                        "estimated_impact": "high",
                        "outreach_angle": "Strong local reputation with mobile booking friction.",
                        "contact_window": {"label": "Tue-Thu 10:30-12:00", "verified": False},
                        "limitations": [],
                    }
                ],
                "summary": {"total_businesses": 1, "tier_a": 1},
            }
            (run_dir / "businesses_base.json").write_text(json.dumps(base), encoding="utf-8")
            (run_dir / "gbp_audit.json").write_text(json.dumps(audit_02), encoding="utf-8")
            (run_dir / "opportunities.json").write_text(json.dumps(opp), encoding="utf-8")

            errors, warnings = validate_run.validate_run_dir(run_dir)
            self.assertEqual(errors, [])
            self.assertTrue(len(warnings) > 0)

            bad_opp = json.loads(json.dumps(opp))
            bad_opp["records"][0]["contact_window"] = {"label": " ", "verified": "yes"}
            bad_opp["records"][0]["buying_signal_score"] = 101
            bad_cw = validate_run.validate_opportunities(bad_opp, "es-chamberi-madrid", {"bzm_0001"}, "deep")
            self.assertTrue(any("contact_window.label" in e for e in bad_cw))
            self.assertTrue(any("contact_window.verified" in e for e in bad_cw))
            self.assertTrue(any("buying_signal_score" in e for e in bad_cw))

            # Negative checks: blocked with score, bool score, broken evidence_ref
            bad_audit = json.loads(json.dumps(audit_02))
            bad_audit["records"][0]["status"] = "blocked"
            self.assertTrue(
                any("score=null" in e for e in validate_run.validate_audit_module("gbp_audit.json", "mzm-02-gbp-audit", bad_audit, "es-chamberi-madrid", {"bzm_0001"}))
            )
            bool_audit = json.loads(json.dumps(audit_02))
            bool_audit["records"][0]["score"] = True
            self.assertTrue(
                any("integer" in e for e in validate_run.validate_audit_module("gbp_audit.json", "mzm-02-gbp-audit", bool_audit, "es-chamberi-madrid", {"bzm_0001"}))
            )
            ev_audit = json.loads(json.dumps(audit_02))
            ev_audit["records"][0]["gaps"][0]["evidence_ref"] = "ev_missing"
            self.assertTrue(
                any("unknown evidence_id" in e for e in validate_run.validate_audit_module("gbp_audit.json", "mzm-02-gbp-audit", ev_audit, "es-chamberi-madrid", {"bzm_0001"}))
            )

            # CSV formula injection neutralization
            out_csv = run_dir / "prospects.csv"
            count = export_csv.export_csv(
                run_dir / "opportunities.json",
                out_csv,
                run_dir / "businesses_base.json",
            )
            self.assertEqual(count, 1)
            with out_csv.open("r", encoding="utf-8-sig") as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual(rows[0]["name"], "'=CMD|' /C calc'!A0")
            self.assertEqual(rows[0]["phone_e164"], "'+34910111222")
            self.assertEqual(rows[0]["secondary_services"], "ai_whatsapp_automation; gbp_local_seo")
            self.assertEqual(rows[0]["niche"], "NFC review cards")
            self.assertEqual(rows[0]["niche_type"], "non_tech")
            self.assertEqual(rows[0]["contact_window_verified"], "false")
            self.assertNotIn("outreach_angle_es", rows[0])

            # Reject missing outreach_angle, invalid report_language, and neutralize formula in outreach_angle
            opp_missing_angle = json.loads(json.dumps(opp))
            opp_missing_angle["records"][0].pop("outreach_angle", None)
            self.assertTrue(
                any("outreach_angle" in e for e in validate_run.validate_opportunities(opp_missing_angle, "es-chamberi-madrid", {"bzm_0001"}, "deep"))
            )
            opp_bad_lang = json.loads(json.dumps(opp))
            opp_bad_lang["report_language"] = "fr"
            self.assertTrue(
                any("report_language" in e for e in validate_run.validate_opportunities(opp_bad_lang, "es-chamberi-madrid", {"bzm_0001"}, "deep"))
            )
            opp_formula = json.loads(json.dumps(opp))
            opp_formula["records"][0]["outreach_angle"] = "=HYPERLINK('http://evil')"
            opp_formula_path = run_dir / "opportunities_formula.json"
            opp_formula_path.write_text(json.dumps(opp_formula), encoding="utf-8")
            out_formula_csv = run_dir / "prospects_formula.csv"
            export_csv.export_csv(opp_formula_path, out_formula_csv, run_dir / "businesses_base.json")
            with out_formula_csv.open("r", encoding="utf-8-sig") as fh:
                formula_rows = list(csv.DictReader(fh))
            self.assertTrue(formula_rows[0]["outreach_angle"].startswith("'="))

        # Prefix-stripped typo dedupe: Castilla Guerrero vs Hotel Castlla Guerrero MUST merge (~34m)
        # Nearby distinct venues: Soho Boutique Urban vs Soho Boutique Málaga MUST NOT merge (~77m)
        malaga_raw = [
            {
                "name": "Castilla Guerrero",
                "category": "hotel",
                "address": "Calle Córdoba 7",
                "lat": 36.7176,
                "lng": -4.4235,
                "source": "tier3_osm_overpass_public",
            },
            {
                "name": "Hotel Castlla Guerrero",
                "category": "hotel",
                "address": "Calle Córdoba",
                "lat": 36.7179,
                "lng": -4.42355,
                "source": "tier3_osm_overpass_public",
            },
            {
                "name": "Soho Boutique Urban",
                "category": "hotel",
                "lat": 36.7155,
                "lng": -4.4250,
                "source": "tier3_osm_overpass_public",
            },
            {
                "name": "Soho Boutique Málaga",
                "category": "hotel",
                "lat": 36.7161,
                "lng": -4.4254,
                "source": "tier3_osm_overpass_public",
            },
        ]
        m_base, m_disc = dedupe_businesses.deduplicate_records(
            raw_records=malaga_raw,
            zone_id="es-soho-malaga",
            country_code="ES",
            locale="es-ES",
            run_mode="deep",
        )
        self.assertEqual(m_base["summary"]["deduped_count"], 3)
        self.assertEqual(m_disc["discarded_count"], 1)
        self.assertEqual(m_disc["items"][0]["reason"], "duplicate_name_prefix_geo")

        # Negative checks: blocked with score, bool score, broken evidence_ref, orphan ref w/ empty evidence, status count mismatch
        with tempfile.TemporaryDirectory() as tmp2:
            run_dir2 = Path(tmp2)
            base2 = {
                "module_id": "mzm-01-maps-zone-discovery",
                "schema_version": "1.0",
                "zone_id": "es-test",
                "run_mode": "deep",
                "country_code": "ES",
                "locale": "es-ES",
                "captured_at": "2026-12-23T16:50:00Z",
                "businesses": [
                    {
                        "business_id": "bzm_0001",
                        "name": "Test Cafe",
                        "primary_category": "cafe",
                        "data_confidence": 0.7,
                    }
                ],
                "summary": {"raw_count": 2, "deduped_count": 1, "discarded_count": 0},
            }
            b_errs, _, _, _ = validate_run.validate_businesses_base(base2)
            self.assertTrue(any("raw_count" in e for e in b_errs))

            empty_ev_audit = {
                "module_id": "mzm-02-gbp-audit",
                "schema_version": "1.0",
                "zone_id": "es-test",
                "run_mode": "deep",
                "captured_at": "not-utc-timestamp",
                "records": [
                    {
                        "business_id": "bzm_0001",
                        "status": "ok",
                        "score": 50,
                        "confidence": 0.7,
                        "signals": {},
                        "gaps": [
                            {
                                "gap_id": "g1",
                                "severity": "medium",
                                "summary": "Missing X",
                                "evidence_ref": "ev_ghost",
                            }
                        ],
                        "evidence": [],
                    }
                ],
                "summary": {"total_businesses": 1, "ok": 0, "partial": 1},
            }
            a_errs = validate_run.validate_audit_module(
                "gbp_audit.json", "mzm-02-gbp-audit", empty_ev_audit, "es-test", {"bzm_0001"}, "deep"
            )
            self.assertTrue(any("unknown evidence_id" in e for e in a_errs))
            self.assertTrue(any("summary.ok" in e for e in a_errs))
            self.assertTrue(any("captured_at" in e for e in a_errs))

            # export_csv.py --web-audit merges website-discovered contacts and socials
            web_path = run_dir2 / "web_audit.json"
            web_path.write_text(
                json.dumps(
                    {
                        "records": [
                            {
                                "business_id": "bzm_0001",
                                "signals": {
                                    "public_email_detected": "hello@cafetest.example",
                                    "whatsapp_url_detected": "https://wa.me/34600999888",
                                    "social_links_detected": {"instagram": "https://instagram.com/cafetest"},
                                },
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )
            opp_path = run_dir2 / "opportunities.json"
            opp_path.write_text(
                json.dumps({"records": [{"business_id": "bzm_0001", "name": "Test Cafe", "priority_tier": "B", "opportunity_score": 65}]}),
                encoding="utf-8",
            )
            out_csv = run_dir2 / "prospects.csv"
            export_csv.export_csv(opp_path, out_csv, None, web_path)
            with out_csv.open("r", encoding="utf-8-sig") as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual(rows[0]["web_email_detected"], "hello@cafetest.example")
            self.assertEqual(rows[0]["whatsapp_url"], "https://wa.me/34600999888")
            self.assertIn("instagram:https://instagram.com/cafetest", rows[0]["social_links"])
            # Newline and NBSP formula-injection evasion checks (CWE-1236)
            self.assertTrue(str(export_csv.sanitize_csv_cell("\n=1+1")).startswith("'"))
            self.assertTrue(str(export_csv.sanitize_csv_cell("\u00a0=1+1")).startswith("'"))
            # Non-string captured_at must fail validation
            bad_cap_base = dict(base2, captured_at=12345, summary={"raw_count": 1, "deduped_count": 1, "discarded_count": 0})
            self.assertTrue(any("captured_at" in e for e in validate_run.validate_businesses_base(bad_cap_base)[0]))

    def test_validate_skills_repo_and_yaml_comment_guard(self) -> None:
        errors = validate_skills.validate_repo(REPO_ROOT)
        self.assertEqual(errors, [], msg="\n".join(errors))

        # Unquoted ' #' comment must be caught!
        with self.assertRaises(ValueError):
            validate_skills.parse_frontmatter("---\nname: test-skill\ndescription: Find each business's #1 bottleneck.\n---\nBody\n")
        # Quoted '#' and CRLF must pass!
        meta, body, _ = validate_skills.parse_frontmatter("---\r\nname: test-skill\r\ndescription: \"Find each business's #1 bottleneck.\"\r\n---\r\nBody\r\n")
        self.assertEqual(meta["description"], "Find each business's #1 bottleneck.")
        self.assertEqual(body.strip(), "Body")

        # MCP launchers: the plugin and the opened clone each need their own root variable.
        def mcp_errors(plugin_arg: str, project_arg: str, project_name: str = "mzm") -> str:
            with tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                (root / "scripts").mkdir()
                (root / "scripts" / "start-mcp.mjs").write_text("", encoding="utf-8")
                (root / ".claude-plugin").mkdir()
                (root / "package.json").write_text("{}", encoding="utf-8")
                plugin = {"mcpServers": {"mzm": {"command": "node", "args": [plugin_arg]}}}
                project = {"mcpServers": {project_name: {"command": "node", "args": [project_arg]}}}
                (root / ".claude-plugin" / "plugin.json").write_text(json.dumps(plugin), encoding="utf-8")
                (root / ".mcp.json").write_text(json.dumps(project), encoding="utf-8")
                return "\n".join(e for e in validate_skills.validate_plugin_manifests(root) if "mcp" in e.lower())

        in_plugin = "${CLAUDE_PLUGIN_ROOT}/scripts/start-mcp.mjs"
        in_project = "${CLAUDE_PROJECT_DIR:-.}/scripts/start-mcp.mjs"
        self.assertEqual(mcp_errors(in_plugin, in_project), "")
        self.assertIn(".mcp.json", mcp_errors(in_plugin, in_plugin))
        self.assertIn("plugin.json", mcp_errors(in_project, in_project))
        self.assertIn("launcher missing", mcp_errors(in_plugin, in_project.replace("start-mcp", "gone")))
        self.assertIn("launcher missing", mcp_errors(in_plugin.replace("start-mcp", "gone"), in_project))
        self.assertIn("other", mcp_errors(in_plugin, in_project, project_name="other"))

        # A broken README image is an error in a checkout, not in an npm install (images are not packed).
        with tempfile.TemporaryDirectory() as tmp:
            for rel, expected in (("checkout", True), ("node_modules/@bobbydelhi/mzm", False)):
                root = Path(tmp) / rel
                root.mkdir(parents=True)
                (root / "package.json").write_text("{}", encoding="utf-8")
                (root / "README.md").write_text("![Preview](docs/preview.png)", encoding="utf-8")
                found = any("missing local image" in e for e in validate_skills.validate_plugin_manifests(root))
                self.assertEqual(found, expected, rel)


if __name__ == "__main__":
    unittest.main()
