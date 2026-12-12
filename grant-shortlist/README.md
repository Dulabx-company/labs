# Grant Shortlist

Tick the open grants you care about from the live GrantScout dataset, then export your shortlist as CSV or as a deadline calendar file (`.ics`).

**What it does:** On load it lists every GrantScout grant whose deadline is today or later, soonest first. **Region and sector filters** above the tables narrow both the main list and **Closing in 30 days** (the rolling next-30-days window, soonest first, with days-left labels): the region select lists All regions plus each region in the dataset in use with its count (derived at runtime from the live feed, rebuilt when the feed lands — never hardcoded), and the sector box matches any of a grant's sectors case-insensitively. Filtering never unticks anything: CSV/ICS exports and the share link always include **all** ticked grants, and the status lines say how many ticked grants the current filter hides. Ticking in the closing section feeds the same shortlist and exports. Tick a grant's checkbox to add it to your shortlist — the shortlist is saved in your browser only (`localStorage`, key `grant-shortlist-ids`), so it survives a reload on this device and never leaves the page. "Your shortlist" shows the picked grants in deadline order. **Export CSV** downloads `grant-shortlist.csv` (title, funder, region, deadline, days until deadline, official funder link, grant id). **Export calendar (.ics)** downloads `grant-shortlist.ics` with one all-day event per picked grant on its deadline day (UID, DTSTART/DTEND, summary, region, funder link), ready to import into any calendar app. **Copy shortlist summary** copies a plain-text summary of every ticked grant (title, funder, region, deadline, URL — one line per grant, filter-proof) to the clipboard with a brief confirmation; a compact ticked-count label ("12 ticked") updates live as ticks change. **Clear shortlist** removes all ticks.

**Who it is for:** Founders and grant writers building a personal application pipeline from the public GrantScout dataset: shortlist the calls that fit, then plan the deadlines in a spreadsheet or a calendar without re-typing titles and links.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking, no account. On load it fetches GrantScout's live public `grants.json`, so it never drifts from GrantScout; the bundled `grants.js` snapshot (open grants at snapshot time) is only a fallback, used if the fetch fails. All grant text renders via `textContent` only — never `innerHTML` — and only absolute `https://` links become links; URLs with embedded credentials (userinfo) are rejected too, because the host a reader sees would not be the host the link opens. Exports are built locally (`Blob` download) — nothing is uploaded anywhere. Confirm every date with the funder before you apply.

**Tests:** `node --test grant-shortlist/tests/` runs the regression tests (live-feed load, past/rolling exclusion, ordering soonest-first, https-only + userinfo link guard, textContent rendering, tick persistence to localStorage, CSV quoting, `.ics` escaping/folding/all-day dates, empty-export refusal, fetch-failure fallback, Closing-in-30-days rolling window + tick-to-export, region + sector filtering over both tables with hidden-tick counting, **plain-text summary format + filter-proof copy + ticked-count label**).

**Status:** alpha.

**Project structure:**
- `index.html` — the shortlist page UI
- `shortlist.js` — feed load, tick state, rendering, CSV/ICS export builders
- `grants.js` — the bundled open-grants snapshot (fallback only); regenerated from the live feed with `scripts/build_grants.py`
- `scripts/build_grants.py` — regenerates `grants.js` from a GrantScout `grants.json` (usage: `python3 scripts/build_grants.py <grants.json> [YYYY-MM-DD]`)
- `tests/shortlist.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root; the Labs `index.html` loads that file from the parent labs repo root.
