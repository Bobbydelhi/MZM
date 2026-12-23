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
                "name": "Clínica Dental Sol",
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
                "name": "Clinica Dental Sol",
                "category": "dental_clinic",
                "public_email": "INFO@CLINICADENTALSOL.ES",
                "whatsapp_url": "https://wa.me/34600111222",
                "lat": 40.431,
                "lng": -3.703,
                "source": "web_search_fallback",
            },
            {
                "place_id": "ChIJ_2",
                "name": "Clínica Cerrada",
                "business_status": "CLOSED_PERMANENTLY",
            },
            {
                "name": "Estudio Dental Norte",
                "phone": "+34910333444",
                "website": "https://estudiopnorte.es",
                "lat": 40.435,
                "lng": -3.701,
                "source": "web_search_fallback",
            },
            {
                "name": "Estudio Dental Norte S.L.",
                "phone": "910333444",
                "lat": 40.4351,
                "lng": -3.7011,
                "source": "directory_fallback",
            },
            # Different businesses sharing central toll-free phone MUST NOT merge
            {
                "name": "Óptica Centro",
                "phone": "+34900123456",
                "lat": 40.41,
                "lng": -3.70,
                "source": "test",
            },
            {
                "name": "Fisioterapia Valle",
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
        # Bad scheme rejected
        clean_bad, _, _ = dedupe_businesses.normalize_url("javascript:alert(1)")
        self.assertIsNone(clean_bad)

        errors, ids, zone_id, _ = validate_run.validate_businesses_base(base)
        self.assertEqual(errors, [])
        self.assertEqual(ids, {"bzm_0001", "bzm_0002", "bzm_0003", "bzm_0004"})
        self.assertEqual(zone_id, "es-chamberi-madrid")

    def test_validate_run_and_export_csv_security(self) -> None:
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
                "report_language": "es",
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
                        "primary_bottleneck": "Sin reserva online ni WhatsApp rápido",
                        "primary_service_id": "lead_web_conversion",
                        "primary_service_name": "Creación o Mejora de Web con Captura de Leads",
                        "secondary_service_ids": ["ai_whatsapp_automation", "gbp_local_seo"],
                        "quick_win": "Añadir botón de WhatsApp y categorías secundarias en GBP",
                        "estimated_impact": "high",
                        "outreach_angle_es": "Buena reputación local, pero fricción móvil al pedir cita.",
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


if __name__ == "__main__":
    unittest.main()
