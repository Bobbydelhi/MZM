"""Edge cases where deduplication could lose a prospect or its contact data."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "skills" / "mzm-orchestrator" / "scripts"))

import dedupe_businesses as dedupe  # noqa: E402


def run(*records: dict, **kwargs) -> tuple[list[dict], list[dict]]:
    base, discarded = dedupe.deduplicate_records(list(records), "es-test", "ES", "es-ES", **kwargs)
    return base["businesses"], discarded["items"]


class TestContactParsing(unittest.TestCase):
    def test_phone_formats(self) -> None:
        cases = [
            ("910 111 222", "ES", "+34910111222"),
            ("0034 910 111 222", "ES", "+34910111222"),
            ("(+34) 910-111-222", "ES", "+34910111222"),
            ("+34 910 111 222; +34 600 111 222", "ES", "+34910111222"),
            ("910 111 222 / 600 111 222", "ES", "+34910111222"),
            ("910,111,222", "ES", "+34910111222"),
            ("+44 (0)20 7946 0958", "GB", "+442079460958"),
            ("020 7946 0958", "GB", "+442079460958"),
            ("06 12 34 56 78", "FR", "+33612345678"),
            ("06 1234 5678", "IT", "+390612345678"),
            ("01 / 123 45 67", "AT", "+4311234567"),
            ("212-555-1234x45", "US", "+12125551234"),
            ("212-555-1234 ext. 45", "US", "+12125551234"),
        ]
        for raw, country, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(dedupe.normalize_phone(raw, country), expected)

    def test_unusable_phones_are_dropped(self) -> None:
        for raw in ("", "call us", "112", "1" * 16, 910111222, None):
            with self.subTest(raw=raw):
                self.assertIsNone(dedupe.normalize_phone(raw, "ES"))

    def test_national_numbers_around_the_world(self) -> None:
        cases = [
            ("0512 34 56 78", "MA", "+212512345678"),
            ("٠٥١٢ ٣٤ ٥٦ ٧٨", "MA", "+212512345678"),
            ("044 55 1234 5678", "MX", "+525512345678"),
            ("910111222, 223", "ES", "+34910111222"),
            ("+241 06 03 12 34", "GA", "+24106031234"),
            ("011 15-2345-6789", "AR", "+5491123456789"),
            ("011 2345-6789", "AR", "+541123456789"),
            ("+0512345678", "MA", "+212512345678"),
            ("+212 0512 34 56 78", "MA", "+212512345678"),
            ("021 23 45 67", "DZ", "+21321234567"),
            ("07 12 34 56 78", "CI", "+2250712345678"),
            ("06 1234 5678", "IT", "+390612345678"),
            ("8 (495) 123-45-67", "RU", "+74951234567"),
            ("06 1 234 5678", "HU", "+3612345678"),
            ("876-555-1234", "JM", "+18765551234"),
            ("24210 12345-6", "GR", "+302421012345"),
            ("0512 34 56 78", "XX", None),
            ("512345678", "XX", None),
            ("+212 512 34 56 78", "XX", "+212512345678"),
        ]
        for raw, country, expected in cases:
            with self.subTest(raw=raw, country=country):
                self.assertEqual(dedupe.normalize_phone(raw, country), expected)

    def test_numbers_with_missing_or_extra_digits_are_dropped(self) -> None:
        cases = [
            ("511 1222", "MX", None),
            ("951 511 122 233", "MX", None),
            ("+52 951 511 12", "MX", None),
            ("951 511 1222", "MX", "+529515111222"),
            ("+52 1 951 511 1222", "MX", "+5219515111222"),
            ("91 011 122", "ES", None),
            ("555-1234", "US", None),
            ("+44 20 7946 0958", "ES", "+442079460958"),
        ]
        for raw, country, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(dedupe.normalize_phone(raw, country), expected)

    def test_mistyped_url_scheme_is_repaired(self) -> None:
        for raw in ("htttps://a.es", "https://https;//a.es", "https://://www.a.es", "https//a.es"):
            with self.subTest(raw=raw):
                self.assertEqual(dedupe.normalize_url(raw)[0], "https://a.es")
        self.assertEqual(dedupe.normalize_url("https-store.es")[0], "https://https-store.es")
        self.assertIsNone(dedupe.normalize_url("javascript:alert(1)")[0])

    def test_only_well_formed_emails_are_kept(self) -> None:
        cases = [
            ("Hola@A.es", "hola@a.es"),
            ("a@a.es; b@a.es", "a@a.es"),
            ("hola@a.es.", "hola@a.es"),
            ("+34910111222", None),
            ("hola at a.es", None),
            ("casa luz@a.es", None),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(dedupe.normalize_email(raw), expected)

    def test_multi_value_website_keeps_first_url(self) -> None:
        for raw in ("https://a.es;https://b.es", "https://a.es ; www.b.es"):
            with self.subTest(raw=raw):
                self.assertEqual(dedupe.normalize_url(raw), ("https://a.es", "a.es", False))

    def test_url_keeps_functional_params_and_drops_tracking(self) -> None:
        url, _, had_utm = dedupe.normalize_url("a.es/p/?lang=es&utm_source=gmb&gclid=1#top")
        self.assertEqual(url, "https://a.es/p?lang=es")
        self.assertTrue(had_utm)


class TestDuplicateDecisions(unittest.TestCase):
    def test_businesses_on_a_booking_platform_are_not_the_same_business(self) -> None:
        kept, _ = run(
            {"name": "Salón Ana", "website": "https://www.treatwell.es/establecimiento/ana", "lat": 40.0, "lng": -3.0},
            {"name": "Barbería Paco", "website": "https://www.treatwell.es/establecimiento/paco", "lat": 40.0005, "lng": -3.0},
        )
        self.assertEqual([b["name"] for b in kept], ["Salón Ana", "Barbería Paco"])

    def test_same_own_domain_nearby_is_one_business(self) -> None:
        kept, dropped = run(
            {"name": "Clínica Sol", "website": "https://clinicasol.es", "lat": 40.0, "lng": -3.0},
            {"name": "Dr. Pérez (Clínica Sol)", "website": "http://www.clinicasol.es/", "lat": 40.0005, "lng": -3.0},
        )
        self.assertEqual(len(kept), 1)
        self.assertEqual(dropped[0]["reason"], "duplicate_domain_location")

    def test_hotels_of_one_group_with_their_own_page_stay_separate(self) -> None:
        items, _ = run(
            {"name": "Luz Suites", "website": "https://grupoluz.es/hoteles/suites", "lat": 40.0, "lng": -3.0},
            {"name": "Mar Plaza", "website": "https://grupoluz.es/hoteles/plaza", "lat": 40.0005, "lng": -3.0},
            {"name": "Mar Plaza Centro", "website": "https://grupoluz.es/es/plaza", "lat": 40.0005, "lng": -3.0},
        )
        self.assertEqual(sorted(b["name"] for b in items)[0], "Luz Suites")
        self.assertEqual(len(items), 2)

    def count(self, *records: dict) -> int:
        return len(run(*({"category": "dentist", "lng": -3.0, **r} for r in records))[0])

    def test_generic_names_with_different_phones_are_never_merged(self) -> None:
        for name in ("Dentiste", "Clínica Dental", "Cabinet dentaire", "Dental Clinic", "Pharmacie", "صيدلية"):
            with self.subTest(name=name):
                self.assertEqual(self.count(
                    {"name": name, "phone": "910111221", "lat": 40.0},
                    {"name": name, "phone": "910111222", "lat": 40.0},
                    {"name": name.upper(), "phone": "910111223", "lat": 40.0005},
                ), 3)
        self.assertEqual(self.count(
            {"name": "Clínica Dental", "phone": "910111221", "lat": 40.0},
            {"name": "Centro Dental", "phone": "910111222", "lat": 40.0},
        ), 2)

    def test_generic_names_need_the_same_spot_or_number_to_merge(self) -> None:
        a = {"name": "Dentiste", "phone": "910111221", "address": "Calle Sol 1, Villaluz", "lat": 40.0}
        cases = [
            ({"phone": "910111221", "lat": 40.0004}, 1),
            ({"phone": "910333444; 910111221", "lat": 40.0004}, 1),
            ({"lat": 40.0001}, 1),
            ({"lat": 40.0004}, 2),
            ({"address": "Calle Sol 1", "lat": 40.0001}, 1),
            ({"address": "Calle Luna 7, Villaluz", "lat": 40.0001}, 2),
        ]
        for other, expected in cases:
            with self.subTest(other=other):
                self.assertEqual(self.count(a, {"name": "Dentiste", **other}), expected)

    def test_own_name_with_different_phones_merges_only_at_the_same_spot(self) -> None:
        a = {"name": "Dental Luzmar", "phone": "910111221", "lat": 40.0}
        self.assertEqual(self.count(a, {**a, "phone": "910333444", "lat": 40.0001}), 1)  # 11 m
        self.assertEqual(self.count(a, {**a, "phone": "910333444", "lat": 40.0004}), 2)  # 44 m
        self.assertEqual(self.count(a, {**a, "phone": None, "lat": 40.0004}), 1)  # point and building

    def test_every_listed_number_is_kept(self) -> None:
        cases = [
            ({"phone": "910 111 222; 600 111 222"}, "+34910111222", ["+34600111222"]),
            ({"phone": "910111222 - 600111222"}, "+34910111222", ["+34600111222"]),
            ({"phone": "+34910111222/+34600111222"}, "+34910111222", ["+34600111222"]),
            ({"phone": "123; 910111222", "other_phones": ["600111222", "910 111 222", "call us"]}, "+34910111222", ["+34600111222"]),
            ({"phone": "910111222"}, "+34910111222", None),
        ]
        for fields, main, others in cases:
            with self.subTest(fields=fields):
                kept, _ = run({"name": "Sol", **fields})
                self.assertEqual((kept[0]["phone_e164"], kept[0].get("other_phones")), (main, others))
        kept, _ = run(
            {"place_id": "1", "name": "Sol", "phone": "910111222", "address": "Calle 1"},
            {"place_id": "1", "name": "Sol", "phone": "600111222"},
        )
        self.assertEqual((kept[0]["phone_e164"], kept[0]["other_phones"]), ("+34910111222", ["+34600111222"]))

    def test_ampersand_and_its_word_are_the_same_name(self) -> None:
        for a, b in (("The Gannet & Ladle", "Gannet and Ladle"), ("Sol & Sal", "Sol y Sal")):
            with self.subTest(a=a):
                items, _ = run(
                    {"name": a, "primary_category": "bar", "lat": 40.0, "lng": -3.0},
                    {"name": b, "primary_category": "bar", "lat": 40.0001, "lng": -3.0},
                )
                self.assertEqual(len(items), 1)

    def test_different_names_with_and_stay_separate(self) -> None:
        items, _ = run(
            {"name": "Bread & Butter", "primary_category": "bar", "lat": 40.0, "lng": -3.0},
            {"name": "Salt and Pepper", "primary_category": "bar", "lat": 40.0001, "lng": -3.0},
        )
        self.assertEqual(len(items), 2)

    def test_chain_branches_far_apart_stay_separate_and_are_flagged(self) -> None:
        kept, _ = run(*({"name": "Farmacia Luz", "lat": 40.0 + i, "lng": -3.0} for i in range(3)))
        self.assertEqual(len(kept), 3)
        self.assertTrue(all(b["is_chain_suspected"] for b in kept))

    def test_merge_keeps_data_from_both_records(self) -> None:
        kept, _ = run(
            {"place_id": "1", "name": "Sol", "address": "Calle 1", "phone": "910111222", "source": "a"},
            {"place_id": "1", "name": "Sol", "category": "dentist", "rating": 4.2, "review_count": 0, "source": "b"},
        )
        self.assertEqual(len(kept), 1)
        merged = kept[0]
        self.assertEqual(merged["primary_category"], "dentist")
        self.assertEqual(merged["phone_e164"], "+34910111222")
        self.assertEqual((merged["rating_raw"], merged["review_count_raw"]), (4.2, 0))
        self.assertEqual(merged["sources"], ["a", "b"])

    def test_closed_businesses_are_only_kept_on_request(self) -> None:
        closed = {"name": "Cerrado", "business_status": "closed_permanently"}
        self.assertEqual(run(closed)[0], [])
        self.assertEqual(run(closed, include_closed=True)[0][0]["business_status"], "CLOSED_PERMANENTLY")

    def test_malformed_records_never_abort_the_run(self) -> None:
        overflow = json.loads('{"name": "Raro", "review_count": 1e999, "rating": 1e999, "lat": "x", "phone": 5}')
        kept, dropped = run("not an object", {"name": "  "}, overflow, {"name": "Normal", "secondary_categories": 3})
        self.assertEqual([b["name"] for b in kept], ["Raro", "Normal"])
        self.assertIsNone(kept[0]["review_count_raw"])
        self.assertIsNone(kept[0]["rating_raw"])
        self.assertEqual([d["reason"] for d in dropped], ["non_object_record", "missing_name"])

    def test_professionals_in_one_building_stay_separate(self) -> None:
        def pair(a: str, b: str) -> int:
            rows = [
                {"name": n, "category": "dentist", "lat": 32.0, "lng": -6.0, "phone": f"+21252300000{i}"} for i, n in enumerate((a, b))
            ]
            return len(run(*rows)[0])

        for a, b in (("Dr. Ahmed Alami", "Dr. Ahmed Alaoui"), ("Clinica Dental Sol 1", "Clinica Dental Sol 2"), ("Dentiste", "Dentiste"), ("Centre de Kinésithérapie et Rééducation Dr A. Benali", "Centre de Kinésithérapie et Rééducation Dr B. Benali"), ("Notaría Juan Pérez", "Notaría Juana Pérez"), ("عيادة الدكتور أحمد العلمي", "عيادة الدكتور أحمد العلوي")):
            self.assertEqual(pair(a, b), 2, (a, b))
        for a, b in (("Dr. Ahmed Alami", "Dr Ahmed Alami"), ("Tornavinto", "Hotel Tornaviento")):
            self.assertEqual(pair(a, b), 1, (a, b))

    def test_empty_input(self) -> None:
        self.assertEqual(run(), ([], []))


if __name__ == "__main__":
    unittest.main()
