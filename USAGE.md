# Guía de instalación y uso — MZM (Money Zone Maker)

**MZM (Money Zone Maker)** combina en un mismo paquete (`@bobbydelhi/mzm`):
1. **Un servidor MCP completo (TypeScript)** con **20 tools reales**, **8 resources (`mzm://...`: 5 estáticos + 3 templates; 18 URIs listables / 42 resolubles)**, **3 prompts**, transporte **stdio + Streamable HTTP**, crawler HTML/UX/píxeles propio con protección SSRF (incluyendo redirecciones e IPv6), descubrimiento multi-tier (Google Places → SerpAPI → OpenStreetMap Overpass), motor determinista de scoring/benchmark/automatización y generador de informes en español.
2. **13 Agent Skills** (`mzm-orchestrator` + `mzm-01` a `mzm-12`: **12 coordinadores + 36 sub-subagentes = 48 roles / 36 unidades de ejecución**) más utilidades Python sin dependencias externas.

---

## 1. Resumen rápido

### ¿Qué hace MZM?
Dada cualquier ciudad, barrio, región o país (y opcionalmente uno o varios rubros), MZM:
1. Geocodifica y genera una cuadrícula solapada (`mzm_plan_zone_grid`).
2. Descubre y deduplica negocios locales (`mzm_discover_businesses` + `mzm_dedupe_businesses`).
3. Audita GBP (`mzm_audit_gbp`), web/conversión/PageSpeed (`mzm_audit_website`), reseñas (`mzm_audit_reputation`) y señales publicitarias/píxeles (`mzm_audit_paid_signals`).
4. Permite guardar enriquecimientos de subagentes/navegador para SEO local/NAP (`mzm-04`), redes (`mzm-06`) y contenido visual (`mzm-07`) vía `mzm_save_module_audit`.
5. Calcula embudo/CRM/fuga de leads (`mzm-09`), automatizaciones IA/WhatsApp (`mzm-10`) y benchmark competitivo real de la zona (`mzm-11`).
6. Prioriza **Tier A / B / C** y exporta entregables en **español** dentro de `runs/<zone_id>/<YYYY-MM-DD>/`:
   - **Principales:** `mzm_report_es.md`, `opportunities.json`, `prospects.csv` (`utf-8-sig` para Excel / Sheets).
   - **Auditorías:** `businesses_base.json`, `gbp_audit.json`, `web_audit.json`, `reputation_audit.json`, `paid_media_audit.json`, `funnel_audit.json`, `automation_audit.json`, `competitor_benchmark.json` (y `seo_local_audit.json`, `social_audit.json`, `visual_audit.json` tras enriquecer).
   - **Auxiliares de ejecución:** `run_manifest.json`, `search_plan.json`, `raw_places.jsonl`, `extraction_log.json`, `discarded.json`, `benchmark_zone_insights.json`.

### ¿Cuándo usar el modo **MCP Server** vs. el modo **Agent Skill**?

| Criterio | Modo **MCP Server** (`mzm-mcp` / alias `mzm`) | Modo **Agent Skill** (`skills/`) |
|---|---|---|
| **Qué aporta** | 20 *tools* ejecutables (crawler real, Overpass/Places, scoring, benchmark, CSV, doctor) + 8 *resources* `mzm://` + 3 *prompts* | Las 13 `SKILL.md` con flujos y prompts detallados de los 48 roles (12 + 36) |
| **Mejor para** | Ejecutar auditorías reales, persistir/consultar runs, filtrar prospectos y conectar API keys de forma limpia | Orquestar en lenguaje natural módulos que requieren navegación/browser (`mzm-04`, `06`, `07`) |
| **Ideal** | **Usar ambos juntos** (MZM MCP expone también `mzm_get_subskill_brief` y `mzm://skills/{skillId}`) | Útil si no quieres levantar un proceso MCP |

---

## 2. Instalación con `npx`

### Prerrequisitos
- **Node.js ≥ 18.18** (incluye `npx`)
- **Python 3.10+** (solo biblioteca estándar, sin `pip install`; soporta override vía `MZM_PYTHON` o fallback `python3` → `python`)

### Estado de publicación npm
> `@bobbydelhi/mzm` **aún no está publicado** en el registro público de npm. El repositorio sí está preparado (`package.json` con `bin`, `exports`, `prepare`, `prepublishOnly`, `publishConfig.access: "public"`, `files` sin `__pycache__` y `LICENSE` MIT). Para instalar vía `npx` directamente desde npm, haz commit/push y ejecuta `npm publish` con una cuenta autorizada en el scope `@bobbydelhi`.

### A. Modo MCP Server (stdio y Streamable HTTP)

**Comando principal (tras publicar `@bobbydelhi/mzm` en npm):**
```bash
npx -y @bobbydelhi/mzm
```

**Directo desde GitHub (una vez hecho commit/push a `Bobbydelhi/MZM`; `prepare` compila automáticamente):**
```bash
npx -y github:Bobbydelhi/MZM
```

**Desde un clon local (hoy mismo, sin publicar en npm):**
```bash
git clone https://github.com/Bobbydelhi/MZM.git
cd MZM
npm install && npm run build

# Arrancar servidor MCP por stdio (default; alias equivalente: mzm)
node dist/src/index.js

# Arrancar servidor MCP por Streamable HTTP
node dist/src/index.js serve --http --host 127.0.0.1 --port 3141
# Healthcheck: http://127.0.0.1:3141/health
```

### B. Modo Agent Skill

```bash
# Instalar las 13 skills en .agents/skills (por defecto)
npx -y @bobbydelhi/mzm install-skills

# Atajos por cliente (no combines --claude, --cursor ni --target a la vez):
npx -y @bobbydelhi/mzm install-skills --claude    # -> .claude/skills
npx -y @bobbydelhi/mzm install-skills --cursor    # -> .cursor/skills
npx -y @bobbydelhi/mzm install-skills --target ./mi-carpeta-skills

# Instalar solo una skill específica:
npx -y @bobbydelhi/mzm install-skills --skill mzm-orchestrator

# Alternativa local directa desde este repo:
node dist/src/index.js install-skills --claude
```

*(Ayuda CLI completa: `mzm-mcp --help` o `mzm -h`.)*

---

### Configuración rápida en clientes habituales

#### Claude Code
```bash
# MCP por stdio (una vez publicado en npm):
claude mcp add mzm -- npx -y @bobbydelhi/mzm

# Local sin publicar en npm (añade solo las API keys que realmente tengas):
claude mcp add mzm \
  -e MZM_OUTPUT_DIR=/ruta/absoluta/a/MZM/runs \
  -- node /ruta/absoluta/a/MZM/dist/src/index.js
```

#### Cursor (`.cursor/mcp.json` o `~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "mzm": {
      "command": "node",
      "args": ["/ruta/absoluta/a/MZM/dist/src/index.js"],
      "env": {
        "MZM_OUTPUT_DIR": "/ruta/absoluta/a/MZM/runs",
        "MZM_DEFAULT_MODE": "deep"
      }
    }
  }
}
```
*(Una vez publicado en npm, cambia a `"command": "npx"`, `"args": ["-y", "@bobbydelhi/mzm"]`.)*

#### Claude Desktop / clientes MCP estándar
```json
{
  "mcpServers": {
    "mzm": {
      "command": "npx",
      "args": ["-y", "@bobbydelhi/mzm"],
      "env": {
        "MZM_OUTPUT_DIR": "/ruta/absoluta/a/runs"
      }
    }
  }
}
```
> **Importante:** no pongas textos placeholder como `"[opcional]"` en variables de API keys dentro del JSON; omite cualquier variable que no vayas a usar para que MZM active limpiamente el fallback Tier 3.

---

## 3. Configuración y variables de entorno

**Ninguna API key es obligatoria.** MZM detecta en vivo qué claves existen y degrada entre Tiers reales.

### Parámetros de ejecución

| Variable | Por defecto | Rango / Valores | Descripción |
|---|---|---|---|
| `MZM_OUTPUT_DIR` | `./runs` | ruta | Carpeta raíz segura para todas las ejecuciones |
| `MZM_DEFAULT_MODE` | `deep` | `deep` \| `quick` | Modo exhaustivo por defecto o muestreo rápido |
| `MZM_INCLUDE_CLOSED` | `false` | `true` \| `false` | Conservar o descartar negocios cerrados permanentemente |
| `MZM_HTTP_TIMEOUT_MS` | `12000` | `2000–120000` | Timeout por petición (incluye lectura streaming del body) |
| `MZM_CONCURRENCY` | `5` | `1–16` | Concurrencia del crawler web |
| `MZM_USER_AGENT` | `MZM-Auditor/1.0 ...` | texto | Cabecera `User-Agent` usada por Nominatim, Overpass y crawler |
| `MZM_MAX_CELLS_DEEP` | `16` | `1–64` | Tope de celdas de cuadrícula en modo `deep` |
| `MZM_MAX_CELLS_QUICK` | `3` | `1–10` | Tope de celdas en modo `quick` |
| `MZM_PYTHON` | auto | binario | Override opcional del ejecutable Python (`python3` → `python`) |
| `MZM_PORT` / `MZM_HOST` | `3141` / `127.0.0.1` | `1–65535` / host | Host/puerto para `serve --http` |

### Conectores API opcionales (sin claves usa Tier 3 público)

| Variable | Tier | Estado actual | Qué desbloquea |
|---|---|---|---|
| `GOOGLE_PLACES_API_KEY` | Tier 1 | Implementado | Geocoding oficial, Places Text Search, Details GBP y hasta 5 reseñas (`mzm-01`, `02`, `05`) |
| `GOOGLE_PAGESPEED_API_KEY` | Tier 1 | Implementado | Core Web Vitals reales de Google (`mzm-03`; si no se define reutiliza `GOOGLE_PLACES_API_KEY`) |
| `META_AD_LIBRARY_TOKEN` | Tier 1 | Implementado | Consulta real de anuncios activos en Meta Ad Library (`mzm-08`) |
| `SERPAPI_API_KEY` | Tier 2 | Implementado | Google Maps y anuncios SERP con validación de dominio (`mzm-01`, `08`) |
| `APIFY_TOKEN` | Tier 2 | Reservado (futuro) | Detectado en `reserved_not_yet_wired` por `doctor`; no usado en runtime aún |
| `DATAFORSEO_AUTH` | Tier 2 | Reservado (futuro) | Detectado en `reserved_not_yet_wired` por `doctor`; no usado en runtime aún |

**Sin ninguna clave configurada (Tier 3 automático):**
- Geocodificación real vía **OpenStreetMap Nominatim**.
- Descubrimiento real de negocios públicos vía **OpenStreetMap Overpass API** (`node`, `way`, `relation`).
- Crawler HTTP/HTML real (**Cheerio + SSRF guard con redirecciones manuales, validación IPv6/mapped, límite 2 MB y timeout de body**) que audita HTTPS, móvil, CMS, `<title>`/`<h1>`, `LocalBusiness` JSON-LD, `tel:`, WhatsApp, formularios, herramientas de reserva, CRM/chat, emails públicos, redes y píxeles (`Meta Pixel`, `Google Ads AW-*`, `GTM`, `GA4`, `TikTok Pixel`, `LinkedIn Insight`).
- Todo dato inaccesible o bloqueado se marca `blocked`/`unavailable`/`error` con **`score: null`** (nunca inventa ni penaliza injustamente).

---

## 4. Superficie MCP completa (20 tools + 8 resources + 3 prompts)

### Tools (20)
- **Sistema y planificación (4):** `mzm_doctor`, `mzm_init_run`, `mzm_list_runs`, `mzm_plan_zone_grid`
- **Fase 1 — Descubrimiento (3):** `mzm_discover_businesses`, `mzm_ingest_raw_places`, `mzm_dedupe_businesses`
- **Fase 2 — Auditorías reales (5):** `mzm_audit_website`, `mzm_audit_gbp`, `mzm_audit_reputation`, `mzm_audit_paid_signals`, `mzm_save_module_audit`
- **Fase 3 — Inteligencia cruzada (2):** `mzm_analyze_funnel_and_automation`, `mzm_benchmark_zone`
- **Fase 4 — Scoring, exports y orquestación (6):** `mzm_score_and_export`, `mzm_run_pipeline`, `mzm_validate_run`, `mzm_export_csv`, `mzm_query_prospects`, `mzm_get_subskill_brief`

### Resources (`mzm://`, 8 definiciones: 5 estáticos + 3 templates / 18 listables / 42 URIs)
- **Estáticos (5):** `mzm://architecture`, `mzm://data-contracts`, `mzm://service-catalog`, `mzm://subagents-index`, `mzm://report-template`
- **Templates (3):** `mzm://skills/{skillId}` (listable: 13 skills), `mzm://skills/{skillId}/prompts` y `mzm://skills/{skillId}/schema` (solo `mzm-01` a `mzm-12`, sin `mzm-orchestrator`)

### Prompts (3)
- `mzm_full_audit` (`zone_query`, `categories?`) — invoca `mzm_run_pipeline` con `run_mode="deep"`
- `mzm_quick_scan` (`zone_query`, `categories?`) — invoca `mzm_run_pipeline` con `run_mode="quick"`
- `mzm_outreach_batch` (`zone_id`, `date`, `tier?`)

---

## 5. Guía de uso con ejemplos reales (< 2 minutos)

### Ejemplo 1: Pipeline completo automático (`deep` por defecto)
```json
{
  "tool": "mzm_run_pipeline",
  "arguments": {
    "zone_query": "Chamberí, Madrid",
    "categories": ["clínica dental"],
    "run_mode": "deep"
  }
}
```
Genera `zone_id: "es-chamberi-madrid"` (orden `cc-<slug-de-la-consulta>`) y guarda todos los artefactos en `runs/es-chamberi-madrid/<YYYY-MM-DD>/`.

### Ejemplo 2: Barrido rápido (`/quick`)
```json
{
  "tool": "mzm_run_pipeline",
  "arguments": {
    "zone_query": "El Poblado, Medellín",
    "categories": ["cafetería"],
    "run_mode": "quick",
    "max_results": 25
  }
}
```

### Ejemplo 3: Auditar una sola web al vuelo (sin crear run)
```json
{
  "tool": "mzm_audit_website",
  "arguments": {
    "url": "https://ejemplo.es",
    "business_name": "Clínica Ejemplo"
  }
}
```

### Ejemplo 4: Filtrar prospectos Tier A
```json
{
  "tool": "mzm_query_prospects",
  "arguments": {
    "zone_id": "es-chamberi-madrid",
    "date": "2026-12-23",
    "tier": "A",
    "primary_service_id": "lead_web_conversion",
    "limit": 10
  }
}
```
*(La fecha `"2026-12-23"` es solo un ejemplo; usa la fecha real del directorio de ejecución.)*

### Ejemplo 5: Enriquecer módulos `mzm-04` / `mzm-06` / `mzm-07` desde navegador
1. Pide `mzm_get_subskill_brief` con `skill_id: "mzm-06-social-presence"` para obtener los prompts del coordinador y los 3 sub-subagentes.
2. Guarda los hallazgos verificados con `mzm_save_module_audit` (`merge: true`).
3. Re-ejecuta `mzm_score_and_export` (si añadiste datos relevantes para `09`/`10`/`11`, ejecuta antes `mzm_analyze_funnel_and_automation` y `mzm_benchmark_zone`).

---

## 6. Solución de problemas rápida (troubleshooting)

### Verificar salud completa
```bash
# 1. Diagnóstico de Node, Python, 13 skills, directorio de salida y conectores
npm run doctor

# 2. Build + tests de integración MCP + validador estricto de skills + tests Python
npm run test:all
```

| Problema | Causa probable | Solución |
|---|---|---|
| `npm ERR! 404` con `npx @bobbydelhi/mzm` | El paquete aún no está publicado en npm | Ejecuta `npm install && npm run build` y usa `node /ruta/a/MZM/dist/src/index.js`, o publica el paquete con `npm publish` |
| `"Blocked private IP target"` / `"Blocked internal hostname"` en `evidence[0].note` | El guard SSRF de `mzm_audit_website` bloqueó una IP privada/loopback/metadata o redirección | Comportamiento de seguridad esperado (`status: "error"`, `score: null`); usa URLs públicas `http://` o `https://` |
| `Access denied: path must point to a run subfolder...` | Intentaste leer/escribir la raíz o fuera de `MZM_OUTPUT_DIR` (o vía symlink) | Usa `zone_id` + `date` o una subcarpeta real dentro de `MZM_OUTPUT_DIR` |
| Muchos `partial` o `unavailable` en `mzm-02`/`mzm-05` | Sin `GOOGLE_PLACES_API_KEY` (OSM no incluye reseñas ni atributos GBP) | Configura `GOOGLE_PLACES_API_KEY` o enriquece con `mzm_save_module_audit` |
| `score` aparece `null` en algunos registros | Estado `blocked`/`unavailable`/`error` (ej. WAF `401/403/429` o sin datos) | Regla de integridad intencional para no penalizar injustamente a un negocio |
| `Permission denied` en scripts Python | Falta bit de ejecución | `chmod +x skills/mzm-orchestrator/scripts/*.py` o invoca con `python3` |
| Acentos o fórmulas en `prospects.csv` | Excel ignora UTF-8 o interpreta `=`, `+`, `-`, `@` como fórmulas | `export_csv.py` usa `utf-8-sig` y neutraliza celdas peligrosas anteponiendo `'` |
