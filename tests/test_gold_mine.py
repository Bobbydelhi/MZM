import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills" / "mzm-orchestrator" / "scripts"))

from export_csv import build_rows  # noqa: E402
from validate_run import GOLD_MINE_CHECKS, validate_gold_mine  # noqa: E402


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

    def test_csv_columns(self):
        rec = {**record(), "call_sheet": {"opener": "=cmd()"}}
        row = build_rows({"records": [rec, {"business_id": "b2"}]})
        self.assertEqual([r["gold_mine"] for r in row], ["true", ""])
        self.assertEqual(row[0]["call_opener"], "'=cmd()")


if __name__ == "__main__":
    unittest.main()
