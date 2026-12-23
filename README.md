# MZM — Money Zone Maker

Sistema modular de **servidor MCP completo (`@bobbydelhi/mzm`)**, **13 Agent Skills** y **utilidades Python** para analizar negocios locales en cualquier zona geográfica, auditar su presencia digital completa y priorizar qué servicios digitales necesitan.

> Para instrucciones prácticas de instalación con `npx` (modo **MCP Server** y modo **Agent Skill**), configuración de clientes (Claude Code, Cursor, Claude Desktop), variables de entorno, ejemplos y *troubleshooting*, consulta [USAGE.md](USAGE.md).

## Arquitectura (12 coordinadores + 36 sub-subagentes = 48 roles)

- **1 skill maestra (`mzm-orchestrator`)**: coordina fases, contratos de datos, validaciones, fallbacks y el reporte final en **español**.
- **12 sub-skills especializadas (`mzm-01` a `mzm-12`)**: cada una despliega **1 subagente coordinador** y **3 sub-subagentes** (36 unidades de ejecución en total) documentados en `references/subagent-prompts.md`.
- **Servidor MCP TypeScript (`src/`)**: **20 tools**, **8 resources (`mzm://...`, 5 estáticos + 3 templates / 18 listables / 42 URIs resolubles)** y **3 prompts**, con transporte **stdio** y **Streamable HTTP**.
- **Estándar**: todas las skills siguen `SKILL.md` de Anthropic (`skill-creator`): frontmatter YAML estricto (`name`, `description`, `compatibility`), divulgación progresiva (`SKILL.md` < 500 líneas + `references/`, `scripts/`, `assets/`, `evals/`), instrucciones en inglés técnico y salidas/reportes para el usuario siempre en español.

## Decisiones clave

| Parámetro | Configuración |
|---|---|
| Conectores | **Tool-agnostic con fallbacks**: Google Places / PageSpeed / Meta Ad Library (Tier 1) → SerpAPI (Tier 2) → OpenStreetMap Nominatim/Overpass + crawler HTML/UX/píxeles público (Tier 3) |
| Alcance por defecto | **Exhaustivo (`deep`)**: cobertura completa por cuadrícula y extracción máxima de información comercial pública. Solo se reduce si el usuario indica `/quick` o `MZM_DEFAULT_MODE=quick` |
| Idioma | `SKILL.md` y esquemas en inglés técnico; reportes y resúmenes finales siempre en **español** |
| Salidas por ejecución | `runs/<zone_id>/<YYYY-MM-DD>/` con JSON por módulo, reporte ejecutivo en Markdown (`mzm_report_es.md`) y CSV filtrable (`prospects.csv`, `utf-8-sig`) |
| Stack | **Node.js ≥ 18.18 / TypeScript** (MCP server + CLI + crawler SSRF-safe) + **Python 3** (solo stdlib para deduplicación, validación, CSV y skills) |

## Estructura del repositorio

```text
MZM/
├── README.md
├── USAGE.md
├── LICENSE
├── package.json
├── package-lock.json
├── tsconfig.json
├── tsconfig.build.json
├── .gitignore
├── .agents/
│   └── environment.json
├── src/
│   ├── index.ts                          # CLI: serve (stdio/--http), install-skills, doctor
│   ├── server.ts                         # Servidor MCP: 20 tools, 8 resources, 3 prompts
│   ├── config.ts                         # Configuración y detección real de conectores
│   ├── types.ts                          # Tipos compartidos y SERVICE_NAMES_ES
│   ├── utils.ts                          # SSRF guard, redirects manuales, realpath, geo/fecha
│   ├── fs-bridge.ts                      # Puente seguro a scripts Python y escritura atómica
│   ├── run-store.ts                      # Persistencia, merge seguro y listado de runs
│   ├── discovery.ts                      # Geocoding + cuadrículas + Places/SerpAPI/Overpass
│   ├── auditors/
│   │   ├── website-auditor.ts            # Auditor HTML/UX/PageSpeed/píxeles (mzm-03)
│   │   └── domain-auditors.ts            # Auditores GBP (02), Reseñas (05) y Paid Media (08)
│   └── intelligence/
│       ├── cross-signal.ts               # Motores Funnel (09), IA/Automatización (10) y Benchmark (11)
│       └── scoring-and-report.ts         # Scoring Tier A/B/C, oferta y reporte ES (12)
├── skills/
│   ├── mzm-orchestrator/
│   │   ├── SKILL.md
│   │   ├── references/
│   │   │   ├── architecture.md
│   │   │   ├── data-contracts.md
│   │   │   ├── service-catalog.md
│   │   │   └── subagents-index.md
│   │   ├── scripts/
│   │   │   ├── validate_run.py
│   │   │   ├── dedupe_businesses.py
│   │   │   ├── export_csv.py
│   │   │   └── validate_skills.py
│   │   ├── assets/
│   │   │   └── report-template.md
│   │   └── evals/
│   │       └── evals.json
│   ├── mzm-01-maps-zone-discovery/
│   └── ... (mzm-02 a mzm-12)
├── tests/
│   ├── mcp-server.test.ts
│   └── test_mzm_scripts.py
└── runs/
    └── .gitkeep
```

## Validación rápida

```bash
npm install
npm run build
npm run doctor
npm run test:all
```

*(O solo validación Python: `python3 skills/mzm-orchestrator/scripts/validate_skills.py && python3 -m unittest discover -s tests -v`.)*
