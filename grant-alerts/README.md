# Grant Alerts

A 30-day closing-soon digest: every grant in the GrantScout public dataset that closes in the next 30 days, soonest first, with a "closing soon" badge for the ones due within a week.

**What it does:** On load it lists grants whose deadline falls between today and today+30 (both ends inclusive). Each row shows the deadline, how soon it closes ("closes today", "in N days"), the grant title linked to the funder's official page, the funder, and the region. Grants with no deadline ("rolling") or a past deadline never appear — a rolling grant cannot be due in 30 days. A region selector (populated from the regions present in the closing list — e.g. EU, GCC, Kuwait) narrows the digest to one region; the choice is shareable as `?region=<name>` (case-insensitive; an unknown region falls back to All regions, matching GrantScout's region view).

**Who it is for:** Founders and grant writers who want a quick, honest answer to "what closes soon?" without trawling the full GrantScout list — and the seed of the alerts add-on in the Dulabx plan (this free alpha is the public digest; paid alerts would be per-region or per-sector).

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. On load it fetches GrantScout's live public `grants.json`, so it never drifts from GrantScout; the bundled `grants.js` snapshot (the grants closing within 30 days at snapshot time) is only a fallback, used if the fetch fails. All grant text renders via `textContent` only — never `innerHTML` — and only absolute `https://` links become links; URLs with embedded credentials (userinfo) are rejected too, because the host a reader sees would not be the host the link opens.

**Email alerts (not sending yet):** The subscribe form registers interest in the 30-day digest by email. The address is stored in the browser only (`localStorage`, key `grant-alerts-email`) — nothing leaves the page, there is no sign-up on a server, and **no email is sent until early access opens**. The page confirms what was saved, shows it back on return visits, and offers a "Remove my email" button that deletes it from the browser.

**Tests:** `node --test grant-alerts/tests/` runs the regression tests (live-feed load, 30-day window edges, past/rolling exclusion, https-only + userinfo link guard, textContent rendering, region selector + `?region=` shareable param incl. unknown→all fallback, and the browser-local subscription: validation, store/confirm/remove, rehydration, absent/blocked storage).

**Status:** alpha.

**Project structure:**
- `index.html` — the digest page UI
- `alerts.js` — window filtering, live-feed load and rendering
- `grants.js` — the bundled closing-soon snapshot (fallback only)
- `tests/alerts.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root; the Labs `index.html` loads that file from the parent labs repo root.
