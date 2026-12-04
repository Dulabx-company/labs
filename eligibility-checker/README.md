# GCC Startup Eligibility Checker

Check which GCC funding programmes your startup qualifies for based on country, sector, and stage.

**What it does:** This tool lets founders and grant writers from GCC startups match their profile (country, sector, stage) against the GCC grant programmes in the GrantScout public dataset. It filters by country/region, sector keyword, and stage hint, then lists matching programmes with funder, deadline, and a brief explanation of why each grant is a match.

**Who it is for:** GCC-based startup founders, grant writers, and ecosystem builders who need to quickly identify relevant funding opportunities without sifting through hundreds of grants.

**How it is built:** Plain HTML, CSS and JavaScript. No build step, no server, no API key, no tracking. Grant data is embedded from GrantScout's public `grants.json` dataset, filtered to GCC countries (UAE, Saudi Arabia, Qatar, Bahrain, Oman, Kuwait) plus a GCC wildcard. Each grant card shows funder, region, deadline, summary, and a derived stage hint.

**Status:** alpha.

**Project structure:**
- `index.html` — the eligibility checker UI
- `README.md` — this file
- (No `projects.json` entry needed — the Labs `index.html` loads `projects.json` from the parent labs repo root)