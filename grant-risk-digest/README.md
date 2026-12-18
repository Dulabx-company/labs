# Grant Risk Digest

Weekly expiring-calls risk digest: every open call closing within 14 days grouped by region (GCC, EU, Nordics), with funding amounts where stated, and a "new since last week" delta. Built from the live GrantScout dataset.

## Live

https://dulabx-company.github.io/labs/grant-risk-digest/

## Data source

The live GrantScout feed (https://dulabx-company.github.io/grantscout/grants.json) is fetched at load time. A bundled snapshot in `grants.js` is used only if the live fetch fails. No numbers are invented — every figure is measured from the live (or bundled) dataset at load time.

## Features

- **14-day window**: grants closing within 14 days, grouped by region (GCC, EU, Nordics, plus other regions present in the feed)
- **Funding amounts**: shown where the source data states them
- **New-since-last-week delta**: stored in `localStorage` to highlight grants that weren't in the previous visit
- **Shareable URL-hash state**: `#region=` encodes the current view; copied links restore exactly the same filter
- **Printable one-page summary**: `@media print` stylesheet renders a clean digest sheet
- **Fail-closed region filtering**: unknown regions show an honest empty state, never another region's data
- **HTTPS-only links**: only absolute `https://` URLs from the source data become links; `javascript:`, `data:`, `http://`, and userinfo URLs are rejected

## Local development

Open `index.html` directly in a browser, or serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Regenerating the bundled snapshot

```bash
python3 scripts/build_grants.py /path/to/grants.json [YYYY-MM-DD]
```

The base date defaults to today (UTC). Pass an explicit date for reproducible runs.

## Tests

```bash
node --test tests/
```

Tests cover:
- `analyzeItems` keeps only the 14-day window, accounts for every skipped row
- Region buckets (GCC groups Gulf states, EU separate, Nordics group, feed regions exact)
- Live feed replaces bundled copy; digest table, counts and skip line are honest
- Only absolute https URLs become links; `javascript:` and userinfo URLs stay text
- URL hash state encodes, merges query-under-hash and fails closed
- Print sheet mirrors the visible digest table, HTTPS-only, fail-closed
- `index.html` ships the controls, print stylesheet, early-access CTA and data scripts

## License

MIT — free, open-source, runs on public data.