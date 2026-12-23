---
description: Check MZM runtime health (Node, Python, 13 Agent Skills, output directory, and active Tier 1/2/3 connectors).
---

Call the `mzm_doctor` MCP tool (or run `node "${CLAUDE_PLUGIN_ROOT}/scripts/start-mcp.mjs" doctor` / `npx -y @bobbydelhi/mzm doctor`) and summarize the result in **Spanish**, highlighting Python 3/Node status, skill and plugin manifest validation (`13 SKILL.md`, 48 roles), writable `MZM_OUTPUT_DIR`, active connector tiers (including `MZM_OVERPASS_URL` if set), and which optional API keys would increase coverage.
