# MZM Data Contracts

All JSON files use UTF-8, `schema_version: "1.0"`, and UTC ISO-8601 `captured_at` (`YYYY-MM-DDTHH:MM:SSZ`).

## Allowed Statuses & Scoring Rule
- `ok` | `partial` | `not_found` | `blocked` | `unavailable` | `error`
- `score`: integer `0..100` or `null`. **Mandatory `null` for `blocked`, `unavailable`, `error`.**
- `confidence`: float `0..1`.
- Every gap in `ok`/`partial` records MUST reference a valid `evidence_id` in `evidence[]`.

## Envelope Shapes
- **`businesses_base.json` (`mzm-01`):** `{ module_id, schema_version, zone_id, run_mode, country_code, locale, captured_at, businesses[], summary: { raw_count, deduped_count, discarded_count } }` (`raw_count == deduped_count + discarded_count`).
- **Audit envelopes (`mzm-02`..`mzm-11`):** `{ module_id, schema_version, zone_id, run_mode, captured_at, records[{ business_id, status, score, confidence, signals, gaps[], evidence[] }], summary: { total_businesses, ok, partial, not_found, blocked, unavailable, error, warnings[] } }`.
- **`opportunities.json` (`mzm-12`):** `{ module_id, schema_version, zone_id, run_mode, report_language: "en"|"es", niche, niche_type: "tech"|"non_tech"|"general", captured_at, records[], summary }` — each record carries `opportunity_score`, `priority_tier` (`A|B|C|unscorable`), `primary_bottleneck`, `primary_service_id`, `primary_service_name`, `secondary_service_ids` (max 2 unique, != primary), `quick_win`, `outreach_angle`, optional `contact_window` (`{ label, verified, source_note, hours_raw }`), optional `attack_diagram_mermaid`, `evidence_gaps_summary`, `limitations`, optional `verify_first`.
  - **`verify_first`** (`{ reason, source, next_step, check_url }`): only on `unscorable`, operational, non-chain records. It is a prompt to check by hand, never a score. `reason` and `source` are one of:
    - `no_website_listed` with `openstreetmap`|`google_profile`|`source_listing`: that source lists no website. This does not prove that none exists.
    - `placeholder_website` with `website_audit`: the listed website served a parked, for-sale or unfinished page (`parked_or_placeholder_site` in `web_audit.json`).
    - `website_error` with `website_audit`: the listed address answered HTTP 404 or 410 (`signals.http_status` in `web_audit.json`).
    - `domain_not_found` with `dns_lookup`: DNS answered that the listed domain does not exist (`signals.domain_not_found` in `web_audit.json`). Timeouts, blocks and other DNS failures never set it.

    Optional `archived_copy` (`{ date, url }`): last copy of the listed website in the Internet Archive.

    `summary.verify_first` counts them; both fields are absent in older runs.

  - **`upcoming_holidays[]`** (`{ date, name, local_name, nationwide }`, next to `records`): next 30 days. Absent when not checked or the country is not covered.
  - **`gold_mine`** (`{ is_gold_mine, checks[6]{ id, result: "yes"|"no"|"unknown", evidence }, risks[] }`): only on scored records. `is_gold_mine` is true only when every check is `yes`. `unknown` means there is no evidence either way: never present it as a fact. `summary.gold_mines` counts them.
  - **`call_sheet`**: only on the leads that get a playbook. `based_on_finding: false` means no problem was observed, so the opener asks a question. Fields added later are absent in older runs.
  - **`do_not_contact`**: `true` when `contact-log.jsonl`, at the top of `MZM_OUTPUT_DIR`, says the business asked not to be contacted. It is matched by phone, website, email, or name within the same zone. Such a record has no `gold_mine`, `call_sheet`, `gift_page` or `verify_first`.
  - **`gift_page`**: `gifts/<name>.html`, a page to show the owner. Only on leads whose `call_sheet.based_on_finding` is true, and at most six.

## Reference Snapshots (Fictional Businesses)
Illustrative values that show the shape of Tier 3 (OSM-only) records:

```json
[
  {
    "business_id": "bzm_0004",
    "zone_id": "es-soho-malaga-espana",
    "name": "Bodega Marejada Azul",
    "primary_category": "bar",
    "opening_hours": { "raw": "Mo-Th 10:00-22:00; Fr,Sa 10:00-22:45; Su 11:00-15:00" },
    "gbp": { "status": "partial", "score": 69 },
    "web": { "status": "ok", "score": 53, "is_parked_or_placeholder": false },
    "reputation": { "status": "unavailable", "score": null },
    "opportunity": { "priority_tier": "B", "opportunity_score": 51, "primary_service_id": "lead_web_conversion" }
  },
  {
    "business_id": "bzm_0022",
    "zone_id": "es-soho-malaga-espana",
    "name": "Café Brumalina",
    "primary_category": "cafetería",
    "opening_hours": { "raw": "Mo-Sa 00:00-24:00; Su 08:00-20:00" },
    "gbp": { "status": "partial", "score": 56 },
    "web": { "status": "partial", "score": 8, "is_parked_or_placeholder": true },
    "reputation": { "status": "unavailable", "score": null },
    "opportunity": { "priority_tier": "unscorable", "opportunity_score": null, "primary_service_id": null }
  },
  {
    "business_id": "bzm_0001",
    "zone_id": "es-centro-historico-malaga-espana",
    "name": "Clínica Dentalumbre",
    "primary_category": "clínica dental",
    "opening_hours": { "raw": "Mo-Sa 09:00-21:00" },
    "gbp": { "status": "partial", "score": 69 },
    "web": { "status": "error", "score": null },
    "reputation": { "status": "unavailable", "score": null },
    "opportunity": { "priority_tier": "unscorable", "opportunity_score": null, "primary_service_id": null }
  }
]
```
*Note: `gbp.status = "partial"` triggers `contact_window.verified = false` (heuristic label).*
