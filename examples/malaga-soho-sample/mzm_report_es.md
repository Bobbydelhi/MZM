# Informe MZM (Money Zone Maker) — Soho, Málaga, España

- **Zona analizada:** Soho, Málaga, España (`es-soho-malaga-espana`)
- **País / idioma de búsqueda:** ES / es-ES
- **Fecha de ejecución:** 2026-12-23
- **Modo de ejecución:** Exhaustivo (`deep`)
- **Negocios detectados (bruto → únicos → descartados):** 40 → 39 → 1
- **Fuentes / conectores usados:** OpenStreetMap Overpass multi-mirror (Tier 3)

## 1. Resumen ejecutivo

Se analizaron **39 negocios únicos** en **Soho, Málaga, España**. Se identificaron **0 prospectos Tier A** (alta oportunidad con evidencia verificada), **5 Tier B**, **7 Tier C** y **27 sin datos suficientes**. El cuello de botella comercial más frecuente en la zona apunta a **Optimización de Google Maps y SEO Local**.

## 2. Panorama digital de la zona

| Dimensión | Negocios evaluados | Madurez media (0–100) | Brecha más frecuente |
|---|---:|---:|---|
| Google Business Profile (02) | 35 | 35 | Faltan categorías secundarias en GBP (34) |
| Web y Conversión (03) | 38 | 22 | Sin sitio web propio (24) |
| SEO Local y NAP (04) | 0 | — | Sin datos en esta ejecución |
| Reputación y Reseñas (05) | 0 | — | Sin datos en esta ejecución |
| Redes Sociales (06) | 0 | — | Sin datos en esta ejecución |
| Contenido Visual (07) | 0 | — | Sin datos en esta ejecución |
| Publicidad Digital (08) | 12 | 2 | Sin anuncios activos detectados (12) |
| Captación, Leads y Seguimiento (09) | 39 | 15 | Sin sistema de reservas (33) |
| Automatización e IA Operativa (10) | 39 | 3 | Sin bot ni respuestas automáticas en WhatsApp (38) |

## 3. Distribución de oportunidades y demanda por servicio

- **Prioridad A (Alta / listo para contactar):** 0 negocios
- **Prioridad B (Media):** 5 negocios
- **Prioridad C (Baja / maduro o bajo potencial):** 7 negocios
- **Sin datos suficientes / bloqueados:** 27 negocios

| Servicio digital prioritario | Nº negocios donde es cuello de botella #1 | % sobre evaluables |
|---|---:|---:|
| Optimización de Google Maps y SEO Local | 9 | 75,0% |
| Creación o Mejora de Web con Captura de Leads | 2 | 16,7% |
| Gestión de Reseñas y Reputación | 0 | 0,0% |
| Campañas de Publicidad Digital (Google Ads / Meta Ads) | 0 | 0,0% |
| Contenido Visual y Gestión de Redes Sociales | 0 | 0,0% |
| Automatización, Agentes IA y WhatsApp | 1 | 8,3% |

## 4. Top prospectos prioritarios (Tier A)

| # | Negocio | Rubro | Puntuación | Cuello de botella principal | Servicio #1 recomendado | Quick win (< 7 días) | Ángulo de contacto |
|---|---|---|---:|---|---|---|---|
| — | Ningún prospecto alcanzó Tier A con la cobertura actual (revisa Tier B en `prospects.csv`) | — | — | — | — | — | — |

### Mejores oportunidades Tier B (muestra para prospección inicial)

| # | Negocio | Rubro | Puntuación | Servicio #1 recomendado | Quick win (< 7 días) |
|---|---|---|---:|---|---|
| 1 | Élite Café | Bar | 57 | Optimización de Google Maps y SEO Local | Completar categorías secundarias, horarios, enlace UTM y primer post en Google Business Profile |
| 2 | Antigua Casa de Guardia | Bar | 51 | Creación o Mejora de Web con Captura de Leads | Publicar landing móvil de 1 pantalla con botón de llamada, WhatsApp y solicitud de reserva o cita |
| 3 | Only You Hotel Málaga | Hotel | 51 | Optimización de Google Maps y SEO Local | Completar categorías secundarias, horarios, enlace UTM y primer post en Google Business Profile |
| 4 | Bombon Boss | Cafetería | 50 | Optimización de Google Maps y SEO Local | Completar categorías secundarias, horarios, enlace UTM y primer post en Google Business Profile |
| 5 | El Rincón del Cervecero | Bar | 50 | Creación o Mejora de Web con Captura de Leads | Publicar landing móvil de 1 pantalla con botón de llamada, WhatsApp y solicitud de reserva o cita |

*(El listado completo filtrable se entrega en `prospects.csv` y el detalle con evidencias en `opportunities.json`.)*

## 5. Benchmark competitivo de la zona (`mzm-11`)

- **Líderes digitales por rubro:** Restaurante: **Mesón Ibérico** (10 negocios) · Cafetería: **Bombon Boss** (10 negocios) · Hotel: **Hotel Atarazanas** (9 negocios) · Bar: **Boston** (10 negocios)
- **Saturación publicitaria detectada:** No verificada
- Solo el 8% (3/36) tiene reserva online visible: ventaja rápida para captar clientes desde móvil.
- Solo el 3% (1/36) integra WhatsApp visible: fricción baja y fácil diferenciación.

## 6. Limitaciones, cobertura y calidad de datos

- **Cobertura de extracción (`mzm-01`):** 100% (5/5 consultas/celdas)
- **Categorías sin resultados en esta fuente:** `clínica dental`
- **Registros bloqueados/no disponibles/error (suma en módulos 02–11):** 76 (mzm-02: 4, mzm-03: 1, mzm-05: 39, mzm-08: 27, mzm-11: 5); llevan `score: null` y **no penalizan** a ningún negocio.
- **Módulos opcionales pendientes de enriquecimiento:** `mzm-04` (SEO local/NAP), `mzm-06` (redes sociales), `mzm-07` (contenido visual)

## 7. Siguientes pasos recomendados

1. Ningún negocio alcanzó Tier A (requiere confianza ≥ 0,55): filtrar `prospects.csv` por `priority_tier = B` (y verificar reseñas/GBP manualmente o con `GOOGLE_PLACES_API_KEY`) antes de contactar.
2. Usar **Optimización de Google Maps y SEO Local** como oferta gancho principal para la prospección en Soho, Málaga, España.
3. Para mayor profundidad en futuras ejecuciones, configura opcionalmente `GOOGLE_PLACES_API_KEY`, `GOOGLE_PAGESPEED_API_KEY`, `META_AD_LIBRARY_TOKEN` o `SERPAPI_API_KEY`.
