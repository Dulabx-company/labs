# EU Partner Finder

Search EU project partners by country, organisation type, SME status, and topic using real CORDIS public data.

**What it does:** This tool lets researchers, companies, and consortium builders find organisations that participate in EU-funded projects. Filter by country (EU and associated), organisation type (Research Organisations, Higher Education, Private companies, Public bodies, SMEs), and topic keywords. Each result links to its official CORDIS project page with full partner details.

**Who it is for:** Consortium coordinators, proposal writers, research managers, SMEs looking for EU project partners, and anyone building Horizon Europe or other EU programme consortia.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. Partner data is regenerated from the official CORDIS Horizon Europe bulk download (<https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip>, snapshot 2026-11-10, downloaded 2026-12-10) by `build_partners.py` in this folder: 279 organisations (one row each, latest participation), picked to cover all 47 EU and associated countries and all five organisation types from the 24,419 Horizon Europe projects. Every partner entry includes its CORDIS organisation ID, country (name and ISO code), activity type, SME flag, website where CORDIS lists one, and a link to the official CORDIS project page. (The previous dataset was 31 partners from a single 2016–2020 marine project.)

**Status:** alpha.

**Sharing a search:** The active filters are written to the URL hash (`#country=…&type=…&sme=…&topic=…`), so a search can be sent to a colleague as a link; opening it restores the same results, and pasting a new hash into an already-open page re-applies it. A “Copy link” button next to the filters copies the current share URL, and a “Print one-page summary” button prints a plain-text table of the current results (organisation, country, type, SME, programme, project and CORDIS id) with the filters and match count. Legacy query links (`?country=…&type=…&sme=…&topic=…`) are still read as a fallback, and `country` accepts a 2-letter ISO code (`#country=DE` or `?country=fr`), not only the full country name this page writes. `?project=` / `?org=` landings stay in the query.

**Data freshness:** The page header shows the snapshot date and partner count from the committed data (for example "Data: CORDIS snapshot · downloaded 2026-11-10 · 279 partner organisations."), so a reader can tell how fresh the data is without opening the source. The date comes from `window.EU_PARTNERS_SNAPSHOT`, written by `build_partners.py` alongside the data; the guard in `tests.match.js` fails if the header date stops being a real ISO date. `build_partners.py` re-downloads the live CORDIS zip on the next expiry run (scheduled 2026-12-17) and refreshes both the data and the date in one small PR.

**Project and organisation pages:** Every result card links to two landings built from the same committed snapshot: `?project=<CORDIS project id>` lists the organisations in this snapshot that take part in that project, and `?org=<organisation id>` shows the organisation and its project(s). An id that is not in the snapshot shows a clear empty state («No partners found…») instead of fabricating a partner. Both landings link back to the search.

**Country pages:** A “Browse by country” strip under the results links to `?country=<name>` landings (the 2-letter ISO form, e.g. `?country=DE`, also resolves) showing that country's partner organisations and projects from the committed snapshot, shareable as a URL and linking back to the search. A country with no partners in the snapshot shows a clear empty state instead of fabricating a partner.

**Project structure:**
- `index.html` — the partner finder UI
- `partners.js` — the embedded partner data (generated from the CORDIS Horizon Europe bulk CSV, see above)
- `build_partners.py` — regenerates `partners.js` from a fresh download of the official CORDIS zip (no API key needed)
- `tests.match.js` — regression checks (`node tests.match.js`), including that every country in the picker returns at least one partner
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root (slug `eu-partner-finder`, status `alpha`).