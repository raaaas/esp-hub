# Security Policy

## Reporting a Vulnerability

If you discover a security issue in ESPHub (such as XSS via shared links, server-side request forgery in datasheet fetching, auth/OAuth flaws, or unsafe flashing behavior), **please do not open a public issue**.

Report it privately via GitHub **Security Advisories** (the **Security → Report a vulnerability** tab on this repository) with:
1. A concise description of the issue and potential impact.
2. Steps to reproduce (or a minimal proof-of-concept).
3. Affected file paths or endpoints if known.

## Security & Hardware Safety Model

- **Untrusted shared projects**: `#project=` and `#replay=` URL fragments are treated strictly as plain text and validated before rendering. Never flash code without reviewing it first.
- **No client-side secrets**: GitHub App secrets, tokens, and API keys are read strictly on the server via environment variables (see `.env.example`).
- **Safe URL enforcement**: Hardware templates and submissions accept only `https://` / `http://` reference URLs (`javascript:` and `data:` schemes are rejected by CI and runtime sanitizers).
- **Datasheet fetcher**: Remote datasheet fetches apply SSRF protections and plain-text sanitization before parsing.
- **Physical safety**: Relay modules controlling AC mains must be rated and enclosed safely. 3.3V-only chips must never be connected to 5V supply pins.
