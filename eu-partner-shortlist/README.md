# EU Partner Shortlist

Filter EU project partners from the real CORDIS public snapshot, tick the ones you want, and export your shortlist as CSV or a printable one-page summary.

**What it does:** Pick partners by country, organisation type, SME status and topic keyword (the same CORDIS snapshot as [EU Partner Finder](../eu-partner-finder/)), tick the organisations you want to approach, then download the shortlist as a CSV file (name, country, organisation type, SME flag, programme, project title, CORDIS link, website) or print a one-page summary with counts by country and SME. **Tick all visible** ticks every partner the current filters show in one click (ticks hidden by the filters are kept), and **Untick visible** removes ticks from the visible partners only. Ticks are saved in your browser only, so you can close the page and come back to the same shortlist. Nothing is sent to a server.

**Who it is for:** Consortium coordinators and proposal writers turning a Partner Finder search into a concrete outreach list, research managers preparing a partner shortlist for a call, and SMEs building a contact list for Horizon Europe or other EU programmes.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. Partner data is loaded from the EU Partner Finder's committed `partners.js` snapshot (generated from the official CORDIS Horizon Europe bulk download — <https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip> — 279 organisations covering 47 EU and associated countries), so this page never carries a second copy that can drift. CSV fields are quoted and formula-neutralised, and only absolute `https://` URLs without embedded credentials become links. Regenerate the underlying snapshot with `../eu-partner-finder/build_partners.py`.

**Status:** alpha.

**Project structure:**
- `index.html` — the shortlist UI (finder controls, shortlist table, export actions, printable summary)
- `shortlist.js` — filtering, ticking/persistence, CSV and print-summary generation, rendering
- `tests.match.js` — regression checks (`node tests.match.js`)
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root (slug `eu-partner-shortlist`, status `alpha`).
