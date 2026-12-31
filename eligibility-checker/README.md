# GCC Startup Eligibility Checker

Check which GCC funding programmes your startup qualifies for based on country, sector, and stage.

**What it does:** This tool lets founders and grant writers from GCC startups match their profile (country, sector, stage) against the GCC grant programmes in the GrantScout public dataset. It filters by country/region, sector keyword, and stage hint, then lists matching programmes with funder, deadline, and a brief explanation of why each grant is a match.

**Who it is for:** GCC-based startup founders, grant writers, and ecosystem builders who need to quickly identify relevant funding opportunities without sifting through hundreds of grants.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. On load it fetches GrantScout's live public `grants.json` and filters it to the GCC regions — the six GCC countries (UAE, Saudi Arabia, Qatar, Bahrain, Oman, Kuwait) plus the GCC-wide programmes (region `GCC`), which match any of the six in the country selector — so it never drifts from GrantScout. The bundled `grants.js` (the GCC programmes from GrantScout's committed grant files — the per-programme JSON under `data/gulf/` in [Dulabx-company/grantscout](https://github.com/Dulabx-company/grantscout)) is only a fallback, used if the fetch fails. Past-dated programmes are dropped. Grant text renders via `textContent` only, and only absolute `https://` links become links — anything else renders as plain text. Each grant card shows funder, region, deadline, summary, and a derived stage hint. The country/sector/stage selections ride in the URL hash (`#country=&sector=&stage=`), so a copied link re-applies the same matches; only the page's own option values are honoured. A print button renders a one-page summary (`Programme / Funder / Region / Deadline`) of the current matches.

**Tests:** `node --test eligibility-checker/tests/` runs the regression tests (live-feed load and offline fallback — network failure, HTTP error, malformed JSON, unusable payload — country/sector/stage controls, https-only link guard, textContent rendering, URL-hash share state, printable summary).

**Error handling:** every live-feed failure path is covered and tested: a network failure, a non-2xx HTTP status, an unparseable (non-JSON) payload, and a valid payload with no usable GCC grants all keep the bundled copy on screen and show an honest status line instead of a blank page or a crash. `normalizeItems` validates each entry (required `title`/`funder`/`region`, a `rolling` or future ISO `deadline`, a GCC region; malformed entries are dropped rather than invented), and link/`window`/`hash` access is guarded so the tool degrades instead of throwing.

**For design partners (end-to-end runbook):**
1. Open the live demo: https://dulabx-company.github.io/labs/eligibility-checker/ — it works with no install, no build and no key.
2. Pick a country, type a sector, pick a stage, and press *Check*. Results and match reasons render; the URL hash updates so the link you copy reproduces the same view.
3. *Copy link* puts a shareable URL on the clipboard; *Print summary* opens a one-page programme list.
4. Reproduce the regression suite anywhere with Node: `node --test eligibility-checker/tests/` from the labs repo root (offline; the feed is stubbed). All tests must pass before relying on the tool.

**Status:** beta.

**Project structure:**
- `index.html` — the eligibility checker UI
- `eligibility.js` — matching logic, live-feed load and rendering
- `grants.js` — the bundled grant data (fallback only)
- `tests/eligibility.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root (the slug `eligibility-checker` entry, added in PR #3); the Labs `index.html` loads that file from the parent labs repo root.