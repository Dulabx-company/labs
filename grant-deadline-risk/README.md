# Grant Deadline Risk Dashboard

An alpha tool that reads the live GrantScout dataset (`https://dulabx-company.github.io/grantscout/grants.json`) in the browser and presents a **region-over-time risk table**:

| Region | Within 7 days | Within 14 days | Within 30 days | No closing date | Busiest deadline week | Total in window |
|--------|---------------|----------------|----------------|-----------------|----------------------|-----------------|
| GCC    | …             | …              | …              | …               | Mon 2026-12-14 (3)   | 12              |
| EU     | …             | …              | …              | …               | Mon 2026-12-21 (8)   | 47              |
| Nordics| …             | …              | …              | …               | Mon 2026-12-07 (2)   | 9               |

## What it shows (per region bucket)

- **Calls closing within 7 / 14 / 30 days** — honest counts measured from the live dataset at load time.
- **Grants with no closing date** — rolling, blank, malformed or missing deadlines, counted separately.
- **Busiest single deadline week** — the Monday-start week with the most deadlines across a 365-day horizon.
- **Total in window** — all grants with a valid deadline in the next 30 days.

## Region buckets

- **All regions** — everything.
- **GCC** — Saudi Arabia, UAE, Qatar, Oman, Kuwait, Bahrain, and explicit `GCC` tags.
- **EU** — grants tagged `EU`.
- **Nordics** — Denmark, Norway, Finland, Sweden, Iceland, and explicit `Nordics`/`Nordic` tags.
- Any other region present in the feed appears as its own bucket.

## Features

- **Live data first** — fetches `grants.json` from GrantScout on every load; a bundled 30-day snapshot (`grants.js`) is used only as a fallback if the fetch fails.
- **Shareable URL-hash state** — `#region=Gulf` (or `?region=Gulf`) restores the exact view; hash wins over query.
- **Copy-link button** — copies a shareable link with the current region.
- **Printable one-page summary** — `@media print` hides controls/footers and prints the risk table with metadata.
- **Fail-closed unknown regions** — an unknown `?region=` or `#region=` shows an honest “Unknown region” message and no data until the user picks a valid bucket.
- **Early-access / feedback CTA** — footer matches the PR96 pattern for paying design partners.
- **No secrets, no paid APIs, no backend** — pure static HTML/CSS/JS on GitHub Pages.
- **HTTPS-only links** — only absolute `https://` grant URLs become links; `javascript:` and userinfo URLs are rejected.

## How to run locally

```bash
cd labs/grant-deadline-risk
npx serve .
# open http://localhost:3000
```

## Tests

```bash
cd labs/grant-deadline-risk/tests
node --test risk-dashboard.test.js
```

19 tests covering:
- data filtering and accounting (every input row → kept / no-date / past / outside / duplicate / incomplete)
- risk metrics (7/14/30-day counts, no-date count, busiest week)
- region buckets (GCC, EU, Nordics, feed regions)
- URL-hash shareable state (`#region=`, `?region=`, hash wins, fail-closed)
- live-feed replacement and fallback
- HTTPS-only link rendering
- printable summary mirrors the visible table

## Data source

The live dataset is the public GrantScout feed:
`https://dulabx-company.github.io/grantscout/grants.json`

Every grant in that feed has an official funder URL. This dashboard **never invents** funders, deadlines, or numbers — all figures are measured from the live (or bundled) dataset at load time and labeled with the measurement window.

## License

MIT — free, open-source, runs on public data.