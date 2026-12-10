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
API key, no tracking. On load it fetches GrantScout's live public `grants.json`
(~740 grants) so the calendar never drifts from GrantScout; the bundled
`grants.js` (EU deadlines) and `grants-gcc.js` (Gulf / GCC deadlines) are only
a fallback, used if the fetch fails. Past-dated calls are dropped, and
"rolling" calls (no closing date) stay in the list but cannot become ICS
events, so they are left out of downloads. Only absolute `https://` links
become links — anything else renders as plain text. The region select defaults to
"All regions"; pick any region and the ICS download is scoped to it. The
per-region buckets are **GCC** (every Gulf state grouped), **EU** and
**Nordics** (Denmark, Norway, Finland, Sweden, Iceland), computed from the
live feed at runtime — no hardcoded snapshot. Each bucket downloads its own
`grant-deadlines-<region>.ics` (for example `grant-deadlines-nordics.ics`),
and a `?region=` deep link (for example
`grant-calendar/?region=Nordics`, case-insensitive) pre-selects that region.
An unknown region is rejected: the table stays empty and no ICS downloads
until a valid region is picked.

**Tests:** `node --test grant-calendar/tests/` runs the regression tests
(default region, live-feed load and offline fallback, URL scheme guard, ICS
escaping, well-formed GCC, EU and Nordics ICS, region split and
invalid-region fail-closed behaviour).

**Status:** beta.