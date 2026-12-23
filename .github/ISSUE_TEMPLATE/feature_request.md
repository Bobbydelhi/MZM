---
name: Feature Request
about: Propose a new connector, audit signal, niche preset, or tracker enhancement
title: "feat: "
labels: ["enhancement"]
---

## Problem / Opportunity
What concrete workflow gap does this solve?

## Proposed Design
Which layer does this touch (`src/`, `skills/mzm-XX`, `report.html`, CLI, or MCP)?

## Invariants Check
- [ ] Preserves `score: null` on `blocked`/`unavailable`/`error`
- [ ] Preserves English-first repo (Spanish runtime override only)
- [ ] Preserves SSRF, path-traversal, XSS, and CWE-1236 guards
