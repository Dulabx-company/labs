# Grant Deadline Calendar Feed (grant-calendar-ics)

A small Labs tool that builds a grant-deadline calendar file (ICS) from the
**live GrantScout dataset** (`grants.json`), filtered by a region and a
deadline window of your choice — unlike the fixed per-region feeds in
`grant-calendar/`, you pick the region and the window.

- Region: All regions, Gulf (every GCC state grouped), Nordics, EU, plus any
  other region the live feed carries.
- Window: next 7, 30, 90 (default), 180 or 365 days.
- Rolling grants (no closing date) stay out of the window by default; tick
  "also list rolling grants" to see them on the page. They never enter the
  ICS file — there is no date to put an event on.
- Past deadlines and dateless/non-ISO entries are dropped; only absolute
  `https` funder links become links.
- The view is shareable: `?region=Gulf&days=30&rolling=1` reproduces it.
  An unknown region is rejected (fail-closed) instead of widening the feed.

Download the ICS and subscribe/import it in your calendar app. The file is a
snapshot of the live dataset at download time; re-download when the window
passes. For standing, regenerated per-region feeds, see
[`grant-calendar/`](../grant-calendar/).

Tests: `node --test tests/` (date parse, window/region filter, ICS
escaping, DTSTAMP and folding). No build step, no secrets, no paid APIs.

Built by Dulabx Labs. Deadlines come from the GrantScout public dataset —
confirm every date with the funder before you apply.
