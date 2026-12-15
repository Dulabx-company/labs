# Grant-Proposal Outline Generator

Pick a public call type documented on the Dulabx research page and
get a proposal outline structured only from the sections, page
limits and attachments that page quotes from the funder's own
documents — each item linked to its official source.

## For whom

Founders, researchers and grant writers who have chosen a funder and
need its real structure before drafting: Horizon Europe's Part A /
Part B split, the EIC Accelerator's 12-page short and 20-page full
proposals, Vinnova's e-service form and mandatory template
attachments, SIDF's Project Financing document list, or SME Bank's
partner-bank route.

## What it does

- Lists five documented call types (Horizon Europe HE RI, EIC
  Accelerator, Vinnova, SIDF, SME Bank) seeded **only** from
  <https://dulabx-company.github.io/research/grant-proposal-outline/>
  (funder pages read directly, verified 15 Dec 2026). No sections,
  deadlines, amounts or eligibility are invented; annexes the form
  lists as conditional (“only where the call asks”) are labelled as
  such, never as mandatory.
- Picking a call type renders its outline with the funder's stated
  page limits (12 / 20 pages for the EIC, 10-page implementation
  plan, one-page Vinnova CVs) and an official-source link per item.
- The pick goes into the URL hash on every change (no server, no
  query string), so opening a copied link reproduces the same
  outline; a legacy query link still works as fallback. Malformed
  or unknown ids in a shared link fail closed to the first template.
- Prints the outline alone (print stylesheet hides the rest of the
  page). Copy or download the selected outline as a plain-text file
  from the export row under the picker.
- Client-side only, no build, no secrets, no paid APIs, no
  tracking. Rendering is textContent-only; only absolute https://
  URLs without embedded credentials on allowlisted official hosts
  become links.

## Provenance

Templates paraphrase text quoted on the research page; every
section's `url` is the official funder page it came from (ec.europa.eu,
eic.ec.europa.eu, vinnova.se, sidf.gov.sa, smebank.gov.sa). SME Bank
is included honestly as "no direct application": its co-financing
runs through partner banks, so its outline is the route, one item.
**The official call text governs** — confirm every section, limit
and attachment in the current call before writing.

## Tests

`node --test tests/` (DOM-stub regression suite: bundled-template
integrity, safeHref / allowlist, normalizeTemplates failing closed,
allowlist host spot-checks, unknown-id fallback, rendering, hash
sharing, plain-text export).

This project is registered in `projects.json` at the labs repo root
(slug `proposal-outline-generator`, status `alpha`).
