# Real Run Sample — Málaga (Soho & Centro Histórico)

Clean, **secret-free, anonymized** sample output produced by a live `mzm_run_pipeline` run over **Soho, Málaga, Spain** on **2026-12-23** (`deep` mode, Tier 3 public OpenStreetMap stack, zero API keys).

## Live Run Summary

| Zone | Categories | Time | `mzm-01` Coverage | Raw → Unique → Discarded | Tier A / B / C / Unscorable | Notable Leaders |
|---|---|---:|---:|---|---|---|
| **Soho, Málaga** | restaurante, cafetería, clínica dental, hotel, bar | **5.36 s** | 100% (5/5; `clínica dental` empty in OSM) | **40 → 39 → 1** (`Hotel Castlla Guerrero` merged via `duplicate_name_prefix_geo`) | 0 / 5 / 7 / 27 | Restaurant: *Mesón Ibérico* · Cafe: *Bombon Boss* (excludes parked domain) · Hotel: *Hotel Atarazanas* · Bar: *Boston* |
| **Centro Histórico, Málaga** | clínica dental, fisioterapia, restaurante, hotel, peluquería | **8.76 s** | 100% (5/5, 0 empty) | **40 → 40 → 0** | 0 / 2 / 13 / 25 | Dental: *Adeslas Dental* · Physio: *Psicoterapia Redes* (1 peer) · Restaurant: *El Mesón de Cervantes* · Hotel: *Spa Palacete Álamos* · Salon: *Agustín e Hijos Peluqueros* |

## Verified Findings
- **Multi-mirror failover:** primary `overpass-api.de` returned `ECONNREFUSED`; MZM rotated automatically to healthy mirrors (`overpass.openstreetmap.fr` / `maps.mail.ru`) in `<9s`.
- **Typo-tolerant dedupe:** `Castilla Guerrero` and `Hotel Castlla Guerrero` (34 m apart) merged without collapsing distinct nearby hotels (`Soho Boutique Urban` vs. `Soho Boutique Málaga`).
- **Parked-domain detection:** `santacanelacafe.com` flagged `parked_or_placeholder_site` (`score: 8`) and excluded from cafe leadership.
- **Spanish booking engines detected:** `Mirai`, `Booking.com`, `Makro.rest`, `Dish.co`, `Treatwell`, `TheFork`.
- **Role-based web emails:** 12 corporate addresses extracted across both zones (`web_email_detected` in `prospects.csv`).
- **Honest confidence (Tier A = 0 without API keys):** `mzm-05` reviews and sparse OSM-only listings are `unavailable` (`score: null`), keeping top leads in Tier B for verification.

## Privacy & Anonymization
- No `raw_places.jsonl` or local filesystem paths included.
- Personal-looking emails, mobile numbers, and personal social URLs in `bzm_0035` were replaced with `[REDACTED_PERSONAL_EMAIL]`, `[REDACTED_PERSONAL_MOBILE]`, and `{}`.

## Files (`es-soho-malaga-espana`)
- [`mzm_report.md`](mzm_report.md) — English executive report with Mermaid attack diagrams.
- [`report.html`](report.html) — Self-contained interactive HTML report (zero CDN).
- [`opportunities.json`](opportunities.json) — `mzm-12` scored output using canonical `outreach_angle`.
- [`prospects.csv`](prospects.csv) — `utf-8-sig` CWE-1236-safe CSV.
- [`businesses_base.json`](businesses_base.json) — Anonymized `mzm-01` records.
- [`benchmark_zone_insights.json`](benchmark_zone_insights.json) — `mzm-11` category leaders & `whitespace_levers`.
- [`extraction_log.json`](extraction_log.json) — Coverage & Overpass failover log.
- [`discarded.json`](discarded.json) — Deduplicated merge log.

## Reproduce
```bash
# Direct CLI (English default; pass --lang es or write prompt in Spanish for Spanish output)
mzm "NFC review cards" "Soho, Málaga"

# Or MCP tool
# mzm_run_pipeline({ zone_query: "Soho, Málaga, Spain", niche: "NFC review cards", country_code: "ES", locale: "es-ES", run_mode: "deep", max_results: 40 })
```
