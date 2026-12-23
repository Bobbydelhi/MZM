---
name: mzm-06-social-presence
description: Discovers official social media channels (Instagram, Facebook, TikTok, LinkedIn, YouTube, X) for local businesses and audits activity cadence, content formats, audience alignment, bio clarity, and profile-to-lead links. Trigger during MZM Phase 2 or whenever the user asks to evaluate social media presence for local businesses, even without naming MZM.
compatibility: Tool-agnostic (Tier 1/2 social search connectors or Apify, Tier 3 public web search & profile snippet inspection; handles login-walled platforms honestly).
---

# MZM 06 — Social Media Presence Audit

Assess which social channels each business actively maintains, whether they publish consistently in formats suited to their local audience, and whether bios drive followers toward contact or booking. Leave visual quality/design aesthetics to `mzm-07-visual-content-audit` and paid ads detection to `mzm-08-paid-media-detection`.

## Specialist hierarchy (1 coordinator + 3 sub-subagents)

Load `references/subagent-prompts.md` before delegating.

- **Coordinator subagent:** `social-presence-coordinator`
  - **Input:** `businesses_base.json` (`business_id`, `name`, `website_url`, `social_links_raw`, `primary_category`, `zone_id`, `locale`).
  - **Output:** `social_audit.json` conforming to `references/output-schema.json`.

### Sub-subagent units

1. **`social-profile-discoverer` (6.1)** — Finds and verifies official Instagram, Facebook, TikTok, LinkedIn, YouTube, and X profiles (matching brand, city, phone, or website to avoid lookalike accounts).
2. **`social-cadence-format-analyst` (6.2)** — Checks posting recency, frequency, format mix (short video/Reels, carousels, stories hints, static posts), visible engagement cues, and local audience relevance.
3. **`social-bio-conversion-auditor` (6.3)** — Evaluates bio clarity (service + location), action links (WhatsApp, booking, Linktree, website), contact buttons, highlights structure, and computes the 0–100 social presence score.

## Workflow

1. Start from `social_links_raw` in `businesses_base.json`, extract additional footer links from `website_url`, and verify missing channels via public web search.
2. Mark login-walled or rate-limited profiles as `status: "partial"` or `"blocked"` (never fabricate follower counts or engagement numbers). When no official profile exists after active search, emit `status: "not_found"`.
3. Merge outputs of 6.1 → 6.2 → 6.3 into `social_audit.json` (using `score: null` for `blocked`/`unavailable`/`error`).
4. Validate `social_audit.json` against `references/output-schema.json`.

## Output contract

Emit `social_audit.json` (`module_id: "mzm-06-social-presence"`, `schema_version: "1.0"`). Summarize findings in Spanish when reporting directly to the user.

## Evaluation

Use `evals/evals.json` to test channel discovery, dormant profiles, and login-wall handling.
