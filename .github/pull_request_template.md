## Summary
- What changed and why (1–3 bullets).

## Verification
- [ ] `npm run build`
- [ ] `npm run doctor`
- [ ] `npm run test:all` (Node + Python + `validate_skills.py`)
- [ ] `python3 skills/mzm-orchestrator/scripts/validate_run.py --run-dir examples/fictional-town-sample` (if report/schema logic changed)

## Invariants
- [ ] English-first repo preserved
- [ ] `score: null` on missing/blocked/unavailable/error data preserved
- [ ] Anti-`paid_ads` #1 rule preserved
- [ ] SSRF, symlink containment, XSS/Mermaid escaping, and CWE-1236 CSV guards preserved
