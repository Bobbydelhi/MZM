"""The CSV is opened in Excel or Sheets by the user: no cell may run as a formula."""

from __future__ import annotations

import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "skills" / "mzm-orchestrator" / "scripts"))

import export_csv  # noqa: E402

PAYLOADS = ("=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", "  =1", "\u00a0=1")


def export(opportunities: dict, businesses: dict | None = None, web: dict | None = None) -> list[dict[str, str]]:
    with tempfile.TemporaryDirectory() as tmp:
        paths = []
        for name, data in (("opp", opportunities), ("biz", businesses), ("web", web)):
            path = Path(tmp) / f"{name}.json"
            if data is not None:
                path.write_text(json.dumps(data), encoding="utf-8")
            paths.append(path)
        out = Path(tmp) / "out" / "prospects.csv"
        export_csv.export_csv(paths[0], out, paths[1], paths[2])
        assert out.read_bytes().startswith(b"\xef\xbb\xbf"), "Excel needs the BOM to show accents"
        with out.open(encoding="utf-8-sig", newline="") as fh:
            return list(csv.DictReader(fh))


class TestExportCsv(unittest.TestCase):
    def test_every_untrusted_column_is_neutralised(self) -> None:
        for payload in PAYLOADS:
            rec = {
                "business_id": payload,
                "secondary_service_ids": [payload],
                "limitations": [payload],
                "contact_window": {"label": payload, "verified": False},
            }
            for key in ("name", "primary_category", "primary_bottleneck", "quick_win", "outreach_angle", "status"):
                rec[key] = payload
            biz = {"business_id": payload, "social_links_raw": {payload: "x"}}
            for key in ("phone_e164", "public_email", "website_url", "whatsapp_url", "maps_url", "address"):
                biz[key] = payload
            web = {"business_id": payload, "signals": {"public_email_detected": payload}}
            rows = export({"niche": payload, "records": [rec]}, {"businesses": [biz]}, {"records": [web]})
            with self.subTest(payload=payload):
                raw_cells = [c for c, v in rows[0].items() if v.lstrip(" \t\r\n\u00a0")[:1] in ("=", "+", "-", "@")]
                self.assertEqual(raw_cells, [])
                self.assertEqual(rows[0]["name"], f"'{payload}")

    def test_quotes_newlines_and_accents_survive(self) -> None:
        name = 'Café "El Peñón", S.L.\nLocal 2; 渋谷'
        rows = export({"records": [{"business_id": "b1", "name": name}, {"business_id": "b2", "name": "Otro"}]})
        self.assertEqual({r["name"] for r in rows}, {name, "Otro"})

    def test_missing_score_is_blank_and_real_zero_is_kept(self) -> None:
        rows = export(
            {
                "records": [
                    {"business_id": "a", "name": "a", "priority_tier": "unscorable", "opportunity_score": None},
                    {"business_id": "b", "name": "b", "priority_tier": "C", "opportunity_score": 0},
                    {"business_id": "c", "name": "c", "priority_tier": "A", "opportunity_score": 80},
                    {"business_id": "d", "name": "d", "priority_tier": "A", "opportunity_score": 95},
                ]
            }
        )
        self.assertEqual([(r["name"], r["opportunity_score"]) for r in rows], [("d", "95"), ("c", "80"), ("b", "0"), ("a", "")])

    def test_empty_run_still_writes_a_header(self) -> None:
        self.assertEqual(export({"records": []}), [])


if __name__ == "__main__":
    unittest.main()
