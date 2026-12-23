# Muestra real de ejecución — Málaga (Soho y Centro Histórico)

Esta carpeta contiene una muestra limpia, **sin secretos y con datos de contacto de aspecto personal anonimizados**, generada por una ejecución real en vivo de `mzm_run_pipeline` sobre **Soho, Málaga, España** el **2026-12-23** en modo exhaustivo (`deep`, Tier 3 público OpenStreetMap sin API keys).

## Resumen de las dos pruebas reales ejecutadas en Málaga

| Zona | Rubros | Duración | Cobertura `mzm-01` | Bruto → Únicos → Descartados | Tier A / B / C / Sin datos | Líderes digitales destacados |
|---|---|---:|---:|---|---|---|
| **Soho, Málaga, España** | restaurante, cafetería, clínica dental, hotel, bar | **5,36 s** | 100% (5/5; `clínica dental` sin nodos en OSM Soho) | **40 → 39 → 1** (`Hotel Castlla Guerrero` fusionado por `duplicate_name_prefix_geo`) | 0 / 5 / 7 / 27 | Restaurante: *Mesón Ibérico* · Cafetería: *Bombon Boss* (excluye dominio aparcado) · Hotel: *Hotel Atarazanas* · Bar: *Boston* |
| **Centro Histórico, Málaga, España** | clínica dental, fisioterapia, restaurante, hotel, peluquería | **8,76 s** | 100% (5/5, 0 categorías vacías) | **40 → 40 → 0** | 0 / 2 / 13 / 25 | Clínica dental: *Adeslas Dental* · Fisioterapia: *Psicoterapia Redes* (1 negocio en OSM) · Restaurante: *El Mesón de Cervantes* · Hotel: *Spa Palacete Álamos* · Peluquería: *Agustín e Hijos Peluqueros* |

## Hallazgos técnicos reales verificados

- **Failover multi-mirror en vivo:** el mirror principal `overpass-api.de` devolvió `ECONNREFUSED` en la VM; MZM rotó automáticamente a mirrors sanos (`overpass.openstreetmap.fr` / `maps.mail.ru`) completando el 100% de las categorías en menos de 9 segundos.
- **Deduplicación con erratas reales:** `Castilla Guerrero` y `Hotel Castlla Guerrero` (34 m de distancia) se fusionaron correctamente como `duplicate_name_prefix_geo` sin fusionar hoteles distintos cercanos (`Soho Boutique Urban` vs. `Soho Boutique Málaga`).
- **Detección de dominios aparcados:** `santacanelacafe.com` fue marcado como `parked_or_placeholder_site` (`score: 8`) y excluido del liderazgo de `cafetería`.
- **Motores de reserva españoles detectados:** `Mirai`, `Booking.com`, `Makro.rest`, `Dish.co`, `Treatwell` y `TheFork`.
- **Emails corporativos extraídos de las webs:** 12 direcciones corporativas entre ambas zonas (p. ej. `info@lafabricadecerveza.com`, `info@bostonmalaga.com`, `info@palaciosolecio.com`), incorporadas automáticamente en `prospects.csv` (`web_email_detected`) y `mzm_query_prospects`.
- **Honestidad de confianza (Tier A = 0 sin API keys):** al no haber `GOOGLE_PLACES_API_KEY`, `mzm-05` (reseñas) y las fichas OSM-only sin web/dirección/teléfono se marcan `unavailable` (`score: null`), por lo que la confianza máxima queda por debajo del umbral `0,55` de Tier A y los mejores prospectos pasan a **Tier B** para verificación previa.

## Privacidad y anonimización

- No se incluye `raw_places.jsonl` ni rutas absolutas locales del sistema.
- Cualquier email de proveedor personal (`yahoo.*`, `gmail.*`, etc.), teléfono móvil de aspecto personal y perfil social personal detectados en datos públicos de OSM (`bzm_0035`) han sido reemplazados por marcadores `[REDACTED_PERSONAL_EMAIL]`, `[REDACTED_PERSONAL_MOBILE]` y `{}` antes de versionar esta muestra.
- Los correos corporativos de empresa/rol publicados en las webs oficiales de negocios locales (`info@...`, `reservas@...`, etc.) provienen de sus sitios públicos auditados.

## Archivos incluidos (`es-soho-malaga-espana`)

- [`mzm_report_es.md`](mzm_report_es.md) — Informe ejecutivo completo en español.
- [`opportunities.json`](opportunities.json) — Salida de `mzm-12` (scoring, servicio #1, quick wins y ángulos en español).
- [`prospects.csv`](prospects.csv) — CSV `utf-8-sig` filtrable con emails web y redes normalizadas (CWE-1236 neutralizado).
- [`businesses_base.json`](businesses_base.json) — Registro base anonimizado (`mzm-01`).
- [`benchmark_zone_insights.json`](benchmark_zone_insights.json) — Líderes por categoría y palancas de oportunidad (`mzm-11`).
- [`extraction_log.json`](extraction_log.json) — Cobertura, `empty_categories` y trazas de failover Overpass.
- [`discarded.json`](discarded.json) — Registro auditable de duplicados fusionados (`duplicate_name_prefix_geo`).

## Cómo reproducirlo

```bash
# Desde el Plugin de Claude Code:
/mzm Soho, Málaga, España — restaurante, cafetería, clínica dental, hotel, bar

# O vía MCP tool:
# mzm_run_pipeline({ zone_query: "Soho, Málaga, España", country_code: "ES", locale: "es-ES", categories: ["restaurante", "cafetería", "clínica dental", "hotel", "bar"], run_mode: "deep", max_results: 40 })
```
