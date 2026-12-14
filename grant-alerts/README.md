# Grant Alerts

A 30-day closing-soon digest: every grant in the GrantScout public dataset that closes in the next 30 days, soonest first, with a "closing soon" badge for the ones due within a week.

**What it does:** On load it lists grants whose deadline falls between today and today+30 (both ends inclusive). Each row shows the deadline, how soon it closes ("closes today", "in N days"), the grant title linked to the funder's official page, the funder, and the region. Grants with no deadline ("rolling") or a past deadline never appear — a rolling grant cannot be due in 30 days. A per-region selector narrows the digest to one bucket; the choice is shareable as `?region=<bucket>` (case-insensitive). Unknown or empty regions fail closed (empty digest, no calendar link — never another region's grants) until the reader picks a valid region.

**Who it is for:** Founders and grant writers who want a quick, honest answer to "what closes soon?" without trawling the full GrantScout list — and the seed of the alerts add-on in the Dulabx plan (this free beta is the public digest; paid alerts would be per-region or per-sector).

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. On load it fetches GrantScout's live public `grants.json`, so it never drifts from GrantScout; the bundled `grants.js` snapshot (the grants closing within 30 days at snapshot time) is only a fallback, used if the fetch fails. All grant text renders via `textContent` only — never `innerHTML` — and only absolute `https://` links become links; URLs with embedded credentials (userinfo) are rejected too, because the host a reader sees would not be the host the link opens.

**Regions (beta):** The selector uses the same buckets as the Grant Deadline Calendar: All regions, Gulf (every GCC member state plus the regional "GCC" label), EU, and Nordics (plus any other region the feed carries, matched exactly). The "Open in Grant Deadline Calendar" link beside it deep-links the selected bucket (`grant-calendar/?region=<bucket>`), so the digest and the calendar ICS for a region always cover the same grants. A static row under the selector links each region straight into the calendar (`?region=Gulf` / `EU` / `Nordics`, plus `closing-soon`) without touching the selector; a test pins those hrefs to the calendar's own buckets so a rename fails loudly. Each grant row still links its official funder page.

**Email alerts (not sending yet):** The subscribe form registers interest in the 30-day closing digest for the region selected on the page by email. The address and that region are stored in the browser only (`localStorage`, keys `grant-alerts-email` and `grant-alerts-region`) — nothing leaves the page, there is no sign-up on a server, and **no email is sent until early access opens**. The page confirms what was saved, shows it back on return visits, and offers a "Remove my email" button that deletes both from the browser.

**Calendar builder (ICS download):** Below the digest, a small builder generates a calendar (`.ics`) file client-side from the grants already loaded on the page — nothing is fetched when you build it. Pick a region (All regions, Gulf, EU, Nordics, plus any other region present in the live dataset) and a window of 7–365 days (clamped to that range; the hint shows the exact count the file will hold). It holds exactly that region's deadlines closing inside the window, soonest first, with the same escaping, 75-octet folding and https-only links as the standing Grant Deadline Calendar feeds, and downloads as `grant-alerts-builder-<region>-<days>d.ics` with Content-Type `text/calendar`. An unknown region fails closed (no file — never another region's calendar), and past or rolling grants never become events. A downloaded file is a snapshot: re-download when the window passes.

**Tests:** `node --test grant-alerts/tests/` runs the regression tests (live-feed load, 30-day window edges, past/rolling exclusion, ordering soonest-first, https-only + userinfo link guard, textContent rendering, per-region buckets + `?region=` shareable param incl. unknown/empty-region fail-closed, static per-region calendar links pinned to the calendar buckets, calendar deep links, the per-region ICS export: escaping, 75-octet folding, DTSTAMP, download name per region, unknown-region fail-closed, the ICS builder: region options incl. feed-only regions, 7–365 day window clamping, generation from the loaded dataset with no extra fetch, download names and fail-closed behaviour, and the browser-local region-scoped subscription: validation, store/confirm/remove, rehydration, absent/blocked storage).

**Status:** beta.

**Project structure:**
- `index.html` — the digest page UI
- `alerts.js` — window filtering, live-feed load and rendering
- `grants.js` — the bundled closing-soon snapshot (fallback only); regenerated from the live feed with `scripts/build_grants.py` (the test suite guards it against drift)
- `scripts/build_grants.py` — regenerates `grants.js` from a GrantScout `grants.json` (usage: `python3 scripts/build_grants.py <grants.json> [YYYY-MM-DD]`)
- `tests/alerts.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root; the Labs `index.html` loads that file from the parent labs repo root.
