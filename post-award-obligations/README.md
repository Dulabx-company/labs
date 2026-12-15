# Post-Award Obligations Tracker

Turn the post-award terms in your grant agreement into a dated checklist: what you owe the funder and when — reports, payment milestones, records/audit windows, procurement and hiring duties — each with a due date you can act on.

**What it does:** Enter your award (name, funder, award date, optional amount and funder link — https only). Then add obligations typed as reporting, payment, records, procurement, hiring or other. Give an obligation either a direct due date, or “days after award”: the due date is computed as award date + offset days, and a direct due date wins when both are set. If neither a due date nor (award date + offset) is known, the item honestly shows “due date unknown” — no date is ever invented. Items are listed with type, due date, owner and notes; you can mark an item done or delete it. Everything is saved in your browser only (`localStorage`, key `post-award-obligations-v1`) — nothing leaves this page, there is no account and no server. **Load example obligations** fills the checklist with template rows that show the shape of a real list (interim/final reporting, interim/final payment checks, records retention, procurement, hiring, IP/publication) — the page and this README both state plainly that these are templates, not any funder's real terms; replace them with the obligations in your own signed agreement. **Export CSV** downloads `<funder>-post-award-obligations.csv` (obligation, type, due date, days after award, status, owner, notes, plus an award row). **Copy summary** copies a plain-text list. **Print summary** renders exactly your obligations into a printable area (the print stylesheet hides the forms) with a source line saying to confirm against your signed agreement. Links render only for absolute `https://` URLs without embedded credentials, and all text renders via `textContent` — never `innerHTML`.

**Who it is for:** Grant winners and their finance/project leads who need the funder's post-award duties — reports, milestones, audit records, procurement and hiring rules — as one dated, owned checklist instead of clauses scattered through an agreement PDF.

**How it is built:** Plain HTML, CSS and JavaScript in `tracker.js`. No build step, no server, no API key, no tracking, no account, no fetch — the examples ship in the page as clearly-labelled templates, and every real obligation and date is entered by you from your own agreement. Exports are built locally (`Blob` download, clipboard, `window.print()`).

**Tests:** `node --test post-award-obligations/tests/` runs the regression tests (due-date computation: explicit-beats-offset, offset-from-award-date, unknown-never-invented; https/userinfo link guard; template examples covering the six obligation families with honest disclaimers; CSV quoting with offset/unknown-due; award save + add/delete/mark-done wiring persisting to localStorage; printable summary built textContent-only).

**Status:** alpha.

**Project structure:**
- `index.html` — the tracker page UI
- `tracker.js` — award/obligation state, due-date computation, rendering, CSV/summary/print builders, template examples
- `tests/tracker.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root; the Labs `index.html` loads that file from the parent labs repo root.
