# EU Partner Finder

Search EU project partners by country, organisation type, SME status, and topic using real CORDIS public data.

**What it does:** This tool lets researchers, companies, and consortium builders find organisations that participate in EU-funded projects. Filter by country (EU and associated), organisation type (Research Organisations, Higher Education, Private companies, Public bodies, SMEs), and topic keywords. Each result links to its official CORDIS project page with full partner details.

**Who it is for:** Consortium coordinators, proposal writers, research managers, SMEs looking for EU project partners, and anyone building Horizon Europe or other EU programme consortia.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. Partner data was harvested on 2026-12-05 from the CORDIS project page of the EMBRIC project (H2020 grant 654008, "European Marine Biological Research Infrastructure Cluster to promote the Blue Bioeconomy"): <https://cordis.europa.eu/project/id/654008> (list of all 31 participants), with each partner linking back to that official CORDIS project page. Every partner entry includes its CORDIS organisation ID, country, activity type, SME flag, website, and a link to the official CORDIS project page.

**Status:** alpha.

**Sharing a search:** The active filters are written to the URL (`?country=…&type=…&sme=…&topic=…`), so a search can be sent to a colleague as a link; opening it restores the same results. The `country` parameter also accepts a 2-letter ISO code (`?country=DE` or `?country=fr`), not only the full country name this page writes.

**Project structure:**
- `index.html` — the partner finder UI
- `partners.js` — the embedded partner data (harvested from the CORDIS project page of EMBRIC, see above)
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root (slug `eu-partner-finder`, status `alpha`).