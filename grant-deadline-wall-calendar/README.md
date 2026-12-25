# Grant Deadline Wall Calendar

A printable wall grid of the next 30 days of grant deadlines: one cell per day, weeks starting Monday, grants soonest first inside each cell. Pick a region/country, then print it A3 landscape for the wall.

**What it does:** On load it fetches GrantScout's live public `grants.json` and shows every grant whose real deadline falls between today and today+30 (both ends inclusive, 31 calendar days). Each cell lists that day's grants — title linked to the official funder page, plus the funder name — or an honest "No deadlines" when the day is empty. Grants with a missing/invalid date ("rolling", blanks, malformed strings), past deadlines, out-of-window dates, duplicate ids and incomplete rows (no id/title/funder/region) are skipped — never invented onto a day — and the skipped counts are shown on the page with the live checked total, so nothing disappears silently. A per-region selector narrows the grid to one bucket; the choice is shareable as `#region=<bucket>` in the URL hash (and the legacy `?region=<bucket>` query still works — the hash wins per field, both keep syncing live, and a pasted hash or back/forward re-applies it; parity with the sibling labs tools). Unknown or empty regions fail closed (empty grid with an honest message — never another region's grants) until the reader picks a valid region. **Copy share link** copies the live `#region=` URL, **Download calendar (.ics)** exports the visible 30-day deadlines for the selected region as an RFC 5545 calendar file (one all-day event per deadline, soonest first, https-only source links, client-side — the same file the team can add to their calendar), and **Print wall calendar** prints only the grid sheet (same rows, same https-only links; an unknown region prints the honest empty state; the ICS download is fail-closed for an unknown region too).

**Who it is for:** Founders and grant writers who want the next month's deadlines on the wall, at a glance, without trawling the full GrantScout list.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. On load it fetches GrantScout's live public `grants.json`, so it never drifts from GrantScout; the bundled `grants.js` snapshot (grants closing within 30 days at snapshot time) is only a fallback, used if the fetch fails. All grant text renders via `textContent` only — never `innerHTML` — and only absolute `https://` links become links; URLs with embedded credentials (userinfo) are rejected too, because the host a reader sees is not the host the link opens.

**Regions:** The selector uses the same buckets as the Grant Deadline Calendar: All regions, Gulf (every GCC member state plus the regional "GCC" label), EU, and Nordics (plus any other region the feed carries, matched exactly). A country value in a shared link resolves to its bucket (Saudi Arabia → Gulf, Denmark → Nordics), case-insensitively.

**Tests:** `node --test grant-deadline-wall-calendar/tests/` runs the regression tests (live-feed load replacing the bundled copy, 30-day window edges incl. invalid calendar dates, past/rolling/outside/duplicate/incomplete skip accounting with the visible skipped line, soonest-first ordering incl. same-day title tiebreak, Monday-start week rows padding, textContent rendering with https-only + userinfo link guard, per-region buckets + `?region=`/`#region=` shareable state incl. unknown/empty-region fail-closed, Copy share link, and the printable grid sheet). `python3 scripts/build_grants.py <grants.json> [YYYY-MM-DD]` regenerates the bundled snapshot; `python3 scripts/check.py` at the labs root must print OK.

**Status:** alpha.

**Project structure:**
- `index.html` — the wall calendar page UI with the print stylesheet
- `wall-calendar.js` — window analysis, region filter, live-feed load and grid rendering
- `grants.js` — the bundled 30-day snapshot (fallback only); regenerated from the live feed with `scripts/build_grants.py`
- `scripts/build_grants.py` — regenerates `grants.js` from a GrantScout `grants.json`
- `tests/wall-calendar.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root; the Labs `index.html` loads that file from the parent labs repo root.
