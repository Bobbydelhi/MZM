# Security Policy

## Threat Model & Built-In Guards

MZM crawls untrusted public business websites, queries external geo/search APIs, and writes local artifacts (`JSON`, `CSV`, `Markdown`, `HTML`). Controls 1 to 6 are enforced in code, and the test suites (`npm run test:all`) cover their main cases:

1. **SSRF Protection (`src/utils.ts` — `assertSafePublicUrl`, `safePublicFetchText`, `isPrivateIp`)**
   - Applies to the business websites MZM reads and to `MZM_OVERPASS_URL`. Other requests go to fixed API hosts.
   - Allows only `http:` and `https:` schemes.
   - Blocks `localhost`, `*.localhost`, `*.local`, `*.internal`, `*.home.arpa`, `metadata`, and `metadata.goog`.
   - Resolves DNS before fetching and rejects private, loopback, link-local (`169.254.0.0/16`), CGNAT (`100.64.0.0/10`), multicast, documentation, IPv4-mapped IPv6 (`::ffff:0:0/96`), NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), Teredo (`2001:0::/32`), discard (`100::/64`), ULA (`fc00::/7`), and link-local IPv6 (`fe80::/10`) targets.
   - Validates every HTTP redirect hop (max 5 redirects) and caps streamed response bodies (`maxBytes`, default 2 MB).
2. **Path Traversal & Symlink Containment (`src/utils.ts`, `src/run-store.ts`)**
   - All run artifacts are confined inside `MZM_OUTPUT_DIR` using canonical `fs.realpath` checks (`assertInsideOutputDirReal`).
   - Rejects symlinks pointing outside `MZM_OUTPUT_DIR` and rejects direct writes to the output root.
3. **HTML / XSS & Mermaid Sanitization (`src/reporting/`)**
   - All scraped/API fields are escaped via `escapeHtml()` before insertion into `report.html` and the pages in `gifts/`.
   - External links are filtered through `sanitizeHref()` (`http:`, `https:`, `tel:`, `mailto:` only; `javascript:` and `data:` are dropped).
   - Mermaid node labels are sanitized via `sanitizeMermaidLabel()` to block diagram/script injection.
   - Neither loads external scripts or stylesheets.
4. **CSV Formula-Injection Neutralization — CWE-1236 (`skills/mzm-orchestrator/scripts/export_csv.py`, `src/reporting/attack-and-html.ts`)**
   - Neutralizes leading `=`, `+`, `-`, `@` (including after spaces/NBSP) and leading control characters (`\t`, `\r`, `\n`) with a leading `'`.
5. **Credential Hygiene (`src/utils.ts` — `sanitizeUrlForLog`)**
   - API keys (`GOOGLE_PLACES_API_KEY`, `GOOGLE_PAGESPEED_API_KEY`, `META_AD_LIBRARY_TOKEN`, `SERPAPI_API_KEY`) are read from environment variables only and never written to run artifacts.
   - URL userinfo and secret query parameters (`key`, `apikey`, `api_key`, `x-api-key`, `access_token`, `token`, `secret`, `password`, `auth`, `authorization`) are redacted before logging.
6. **HTTP MCP Transport (`src/index.ts`)**
   - Binds to `127.0.0.1` by default. On a loopback address it checks the `Host` header against DNS rebinding (`allowedHosts`); on any other address it does not. It has no authentication, and it limits sessions (`MAX_HTTP_SESSIONS = 100`, 30-minute TTL). Do not expose `--host 0.0.0.0` publicly without a reverse proxy and authentication.
7. **Mail and calendar (`commands/mzm-jarvis.md`)**
   - MZM's code has no access to mail or calendar and stores no credentials for them. Jarvis mode is a prompt for Claude, which uses the connectors of the user's own account.
   - The prompt asks for approval of each message and meeting, and treats replies, websites and run files as untrusted data. A prompt is guidance, not enforcement: keep the connector's own approval turned on.

## Reporting a Vulnerability

Please report security issues privately via [GitHub Security Advisories](https://github.com/Bobbydelhi/MZM/security/advisories/new) rather than opening a public issue. Include reproduction steps, affected file/tool, and impact.
