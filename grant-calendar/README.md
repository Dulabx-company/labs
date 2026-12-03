# Grant Deadline Calendar

Grant deadlines as a calendar file, one region at a time.

**Who it is for:** anyone applying for grants with GrantScout — researchers, startup
founders, grant writers — who would rather see every open deadline in their calendar
than in a browser tab.

**What it does:** it lists open grant deadlines from the GrantScout public dataset
(deadline, grant title with the official funder link, funder) and generates a valid
RFC 5545 `.ics` file — for one region or for all regions — that imports into Google
Calendar, Outlook, Apple Calendar and anything else that reads ICS.

**How it is built:** plain HTML, CSS and JavaScript, no build step, no server, no
API key, no tracking. `grants.js` is generated from GrantScout's public
`grants.json` and trimmed to the fields a calendar needs (and to deadlines from
today onwards). Closed calls are dropped rather than listed as if they were open.

**Status:** alpha.