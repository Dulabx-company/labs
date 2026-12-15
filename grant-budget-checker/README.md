# Grant Budget Checker

Pick a call type documented on the Dulabx research page, tick each
quoted pre-award budget rule against your budget, and get a
readiness / gap summary — each rule linked to its official funder
page. The step between the proposal outline and submission that no
covered product touches yet.

## For whom

Founders, researchers and grant writers who have chosen a funder
and must build a budget that passes that funder's published cost
rules: caps, co-financing and eligible cost categories.

## What it does

- Lists four call types (EU grant, Social Development Bank facility,
  SME Bank co-financing, Vinnova) seeded **only** from
  <https://dulabx-company.github.io/research/grant-budget-rules/>
  (funder pages read directly, verified 15 Dec 2026). No caps,
  rates, deadlines or eligibility are invented; funders whose
  budget rules could not be verified (RDIA TAQADAM, KISR PGRP/PDRP,
  KD Fund) are deliberately absent.
- Mark each rule pass or fail for your budget and read the summary:
  a failed rule marked required by the funder blocks outright;
  failed non-gate checks (the published ceilings) do not block.
  The printable summary lists the gaps to fix.
- Picking a call type or ticking a rule writes the pick and answers
  into the URL hash live (no server, no query string), so opening a
  copied link reproduces the same result; pasting a shared link into
  an already-open page applies it live. A legacy query-string link
  still works as fallback. Malformed or unknown ids in a shared link
  fail closed.
- Prints the summary alone (print stylesheet hides the rest of the
  page). Client-side only, no build, no secrets, no paid APIs, no
  tracking. Rendering is textContent-only; only absolute https://
  URLs without embedded credentials on allowlisted official hosts
  become links.

## Provenance

Rules paraphrase text quoted on the research page; every rule's
`url` is the official funder page it came from (ec.europa.eu,
www.sdb.gov.sa, smebank.gov.sa, www.vinnova.se). **The official
call governs** — confirm every rule in the current call text
before you budget.

## Tests

`node --test tests/` (DOM-stub regression suite: bundled-rule
integrity, safeHref / allowlist, normalizeCallTypes failing closed,
allowlist host spot-checks, unknown-id fallback, per-call-type
summaries, hash sharing (including live hashchange), printable gap
summary).

This project is registered in `projects.json` at the labs repo root
(slug `grant-budget-checker`, status `alpha`).
