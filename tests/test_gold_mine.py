import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills" / "mzm-orchestrator" / "scripts"))

from export_csv import build_rows  # noqa: E402
from validate_run import GOLD_MINE_CHECKS, validate_gold_mine, validate_holidays, validate_verify_first  # noqa: E402


def record(results="yes", flag=True, tier="B"):
    checks = [{"id": i, "result": "yes", "evidence": "seen"} for i in sorted(GOLD_MINE_CHECKS)]
    checks[0]["result"] = results
    return {"business_id": "b1", "priority_tier": tier, "gold_mine": {"is_gold_mine": flag, "checks": checks, "risks": []}}


class GoldMineTests(unittest.TestCase):
    def test_accepts_consistent_and_older_records(self):
        self.assertEqual(validate_gold_mine("b1", record()), [])
        self.assertEqual(validate_gold_mine("b1", record("unknown", False)), [])
        self.assertEqual(validate_gold_mine("b1", {}), [])

    def test_rejects_a_gold_mine_without_full_evidence(self):
        self.assertTrue(validate_gold_mine("b1", record("unknown", True)))
        self.assertTrue(validate_gold_mine("b1", record("yes", True, "unscorable")))
        self.assertTrue(validate_gold_mine("b1", record("maybe", False)))
        missing = record()
        missing["gold_mine"]["checks"].pop()
        self.assertTrue(validate_gold_mine("b1", missing))
        self.assertTrue(validate_gold_mine("b1", {"gold_mine": "yes"}))

    def test_holidays_and_saved_copies(self):
        holiday = {"date": "2027-01-06", "name": "Epiphany", "local_name": "Reyes", "nationwide": True}
        self.assertEqual(validate_holidays(None) + validate_holidays([]) + validate_holidays([holiday]), [])
        for bad in ("nope", [1], [{**holiday, "date": "2026-12-99"}], [{**holiday, "nationwide": "yes"}]):
            self.assertTrue(validate_holidays(bad))
        vf = {"reason": "domain_not_found", "source": "dns", "next_step": "x", "check_url": "https://a.example"}
        rec = lambda copy: {"priority_tier": "unscorable", "verify_first": {**vf, "archived_copy": copy}}
        self.assertEqual(validate_verify_first("b1", rec({"date": "2024-06-11", "url": "https://web.archive.org/web/1/x"})), [])
        self.assertTrue(validate_verify_first("b1", rec({"date": "2024-06-11", "url": "javascript:alert(1)"})))

    def test_csv_columns(self):
        rec = {**record(), "call_sheet": {"opener": "=cmd()"}}
        row = build_rows({"records": [rec, {"business_id": "b2"}]})
        self.assertEqual([r["gold_mine"] for r in row], ["true", ""])
        self.assertEqual(row[0]["call_opener"], "'=cmd()")


if __name__ == "__main__":
    unittest.main()
