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
The current region also rides live in the URL hash (`#region=`), so copying
the address bar at any moment — or the **Copy share link** button — shares
exactly what is on screen; the legacy `?region=` link still works (the hash
wins when both are present), and the hash is never sent to a server. The
**Print one-page summary** button opens a printable sheet of the visible
rows (https-only links, rolling grants listed as rolling), generated from
the same view.
An unknown region is rejected: the table stays empty and no ICS downloads
empty until a valid region is picked. The count line names the dated /
rolling split for the selected bucket (for example "6 open deadlines
across all regions (5 dated, 1 rolling (list only))"): rolling calls have
no closing date, so they stay in the list but never become ICS events.

**Subscribable feeds:** static snapshots of the same buckets are published at
`feeds/gulf.ics`, `feeds/eu.ics`, `feeds/nordics.ics`, `feeds/all.ics`
(every dated deadline in every region — the "All regions" view) and
`feeds/closing-soon.ics` (every dated grant closing in the next 30 days,
soonest first, all regions), linked from the calendar page. Paste a feed URL into
Google Calendar, Apple Calendar or
Outlook ("Subscribe to calendar" / "Add calendar from internet") and new
deadlines appear as the feeds are regenerated. They are built by
`scripts/generate-feeds.js`, which loads the real `calendar.js` and reuses
its bucket functions — so a published feed can never disagree with the
in-browser download — then writes the five files from the live
GrantScout feed (falling back to the bundled copy if it is unreachable).
Each feed carries its calendar name (`X-WR-CALNAME`/`NAME`) and, like the
in-browser download, contains only dated all-day events: rolling calls
stay on the page but are never events.

**Regeneration:** `.github/workflows/regen-ics-feeds.yml` regenerates the
four feeds daily from the live `grants.json` (and on manual
`workflow_dispatch`), runs the bucket-parity tests, and merges the result
through a pull request — `main` is protected and requires signed commits,
so there is no direct push. To regenerate by hand:

```
node grant-calendar/scripts/generate-feeds.js --require-live
```

`--require-live` fails loudly if the live feed is down instead of silently
publishing the bundled snapshot; without the flag the bundled
`grants.js`/`grants-gcc.js` fallback is used, as before.

**Tests:** `node --test grant-calendar/tests/` runs the regression tests
(default region, live-feed load and offline fallback, URL scheme guard, ICS
escaping, well-formed GCC, EU and Nordics ICS, region split and
invalid-region fail-closed behaviour, shareable `#region=` hash state with
copy-link and a printable one-page summary, plus the published feeds'
bucket parity with `calendar.js` and the 75-octet folding of multibyte titles).

**Status:** beta.