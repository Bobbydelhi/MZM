---
description: Check MZM runtime health (Node, Python 3, 13 Agent Skills, plugin manifests, output directory, and active Tier 1/2/3 connectors).
---

Call `mzm_doctor` (or run `node "${CLAUDE_PLUGIN_ROOT}/scripts/start-mcp.mjs" doctor` / `npx -y @bobbydelhi/mzm doctor`). Summarize Node/Python 3 status, skill/plugin manifest checks (`13 SKILL.md`, 48 roles), writable `MZM_OUTPUT_DIR`, active connector tiers (including `MZM_OVERPASS_URL` if set), and optional API keys in English (or Spanish if the user wrote in Spanish).
