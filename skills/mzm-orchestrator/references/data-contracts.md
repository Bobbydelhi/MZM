# MZM Shared Data Contracts (`schema_version: "1.0"`)

All 12 sub-skills exchange JSON artifacts inside `runs/<zone_id>/<YYYY-MM-DD>/` so phases stay decoupled, resumable, and verifiable by `scripts/validate_run.py`.

## Global Identifiers

- `zone_id`: lowercase slug derived from country + region/city + area (e.g., `es-chamberi-madrid`, `co-medellin-el-poblado`, `us-tx-austin`). Inherited unchanged by every module.
- `business_id`: stable deterministic ID assigned in `mzm-01` (format `bzm_0001`, `bzm_0002`, ...) after deduplication. Never regenerate or rename `business_id` downstream.
- `run_mode`: `"deep"` (default) or `"quick"` (when `/quick` is requested or `MZM_DEFAULT_MODE=quick`).
- `captured_at`: ISO-8601 UTC timestamp (`2026-12-23T16:50:00Z`).

## Allowed Record `status` Values

Every record in every audit module carries an explicit `status` so `mzm-12` never confuses a missing digital asset with a tool failure:

| Status | Meaning | Commercial Interpretation |
|---|---|---|
| `ok` | Data collected and verified | Use signals as observed |
| `partial` | Some fields collected, others unavailable | Use verified fields; lower `confidence` |
| `not_found` | Actively searched; asset genuinely does not exist (e.g., no website, no social profile, no GBP listing) | Strong gap/opportunity signal |
| `blocked` | Source refused access, hit login wall, or bot check | Operational limitation; do **not** penalize business |
| `unavailable` | Required tool/connector absent and fallback could not verify | Operational limitation; flag in report |
| `error` | Runtime or parsing failure after retries | Retry or exclude from scoring penalty |

## Phase 1 Envelope (`businesses_base.json`)

```json
{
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
      "place_id": "ChIJ...",
      "name": "Clínica Dental Ejemplo",
      "primary_category": "dental_clinic",
      "secondary_categories": ["orthodontist", "cosmetic_dentist"],
      "address": "Calle de Ejemplo 12, 28010 Madrid, España",
      "lat": 40.4321,
      "lng": -3.7024,
      "phone_e164": "+34910000000",
      "public_email": "info@clinicaejemplo.es",
      "website_url": "https://clinicaejemplo.es",
      "maps_url": "https://maps.google.com/?cid=1234567890",
      "maps_url_is_synthetic": false,
      "website_has_utm_raw": false,
      "whatsapp_url": "https://wa.me/34600000000",
      "social_links_raw": {
        "instagram": "https://instagram.com/clinicaejemplo"
      },
      "opening_hours": {},
      "price_level": null,
      "rating_raw": 4.3,
      "review_count_raw": 58,
      "business_status": "OPERATIONAL",
      "is_chain_suspected": false,
      "sources": ["web_search_fallback"],
      "data_confidence": 0.9
    }
  ],
  "summary": {
    "raw_count": 140,
    "deduped_count": 96,
    "discarded_count": 44,
    "grid_cells_planned": 9,
    "grid_cells_completed": 9,
    "coverage_pct": 100.0,
    "empty_categories": [],
    "warnings": []
  }
}
```

## Standard Audit Module Envelope (`mzm-02` through `mzm-11`)

```json
{
  "module_id": "mzm-XX-<slug>",
  "schema_version": "1.0",
  "zone_id": "es-chamberi-madrid",
  "run_mode": "deep",
  "captured_at": "2026-12-23T16:55:00Z",
  "records": [
    {
      "business_id": "bzm_0001",
      "status": "ok",
      "score": 62,
      "confidence": 0.85,
      "signals": {},
      "gaps": [
        {
          "gap_id": "missing_booking_cta",
          "severity": "high",
          "summary": "No above-the-fold CTA or online booking widget found",
          "evidence_ref": "ev_1"
        }
      ],
      "evidence": [
        {
          "evidence_id": "ev_1",
          "source": "web_fetch",
          "url": "https://clinicaejemplo.es",
          "observed_at": "2026-12-23T16:54:12Z",
          "note": "Checked homepage and contact page HTML"
        }
      ],
      "notes": ""
    }
  ],
  "summary": {
    "total_businesses": 96,
    "ok": 80,
    "partial": 6,
    "not_found": 8,
    "blocked": 2,
    "unavailable": 0,
    "error": 0,
    "warnings": []
  }
}
```

### Field rules

- `score`: integer `0–100` (higher = stronger digital health/maturity for that module; `null` when `status` is `blocked`, `unavailable`, or `error`).
- `confidence`: float `0.0–1.0` reflecting data completeness and connector tier.
- `gaps[].severity`: `"critical" | "high" | "medium" | "low"`.
- Every `gap` must reference factual `evidence` (`evidence_ref`) when status is `ok` or `partial`.

## Phase 4 Output Envelope (`opportunities.json`)

Produced by `mzm-12-diagnosis-offer-scoring` and converted to CSV via `scripts/export_csv.py`:

```json
{
  "module_id": "mzm-12-diagnosis-offer-scoring",
  "schema_version": "1.0",
  "zone_id": "es-chamberi-madrid",
  "run_mode": "deep",
  "report_language": "es",
  "captured_at": "2026-12-23T17:10:00Z",
  "records": [
    {
      "business_id": "bzm_0001",
      "name": "Clínica Dental Ejemplo",
      "primary_category": "dental_clinic",
      "status": "ok",
      "opportunity_score": 84,
      "priority_tier": "A",
      "digital_maturity_score": 48,
      "buying_signal_score": 78,
      "data_confidence": 0.86,
      "primary_bottleneck": "Sin sistema de reserva/captura ágil ni respuesta rápida por WhatsApp",
      "primary_service_id": "lead_web_conversion",
      "primary_service_name": "Creación o Mejora de Web con Captura de Leads",
      "secondary_service_ids": ["ai_whatsapp_automation", "gbp_local_seo"],
      "quick_win": "Optimizar ficha GBP con enlace de WhatsApp y categorías secundarias",
      "outreach_angle_es": "Tienen buenas valoraciones en Chamberí, pero los clientes que buscan cita desde el móvil encuentran fricción antes de contactar.",
      "estimated_impact": "high",
      "evidence_gaps_summary": ["mzm-03: Sin reserva online", "mzm-09: Sin sistema de reservas", "mzm-02: Faltan categorías secundarias en GBP"],
      "limitations": []
    }
  ],
  "summary": {
    "total_businesses": 96,
    "tier_a": 22,
    "tier_b": 41,
    "tier_c": 27,
    "unscorable": 6,
    "top_service_demands": {},
    "warnings": []
  }
}
```
