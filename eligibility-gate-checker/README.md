# EU/GCC Eligibility Gate Checker

Tick the official eligibility gates — the screens funders apply before
any reviewer sees your idea — as pass or fail for your situation, and
see a readiness summary: blocked by a failing gate, not through the
gate yet, gates pass with checks remaining, or clear on these gates.

## For whom

Founders, researchers and grant writers preparing a Gulf or EU
application who want to discover, before drafting, whether they are
screened out on ownership, place of establishment, age, consortium
form, co-financing, funding rate or eligible costs.

## What it does

- Lists 23 gates (eligibility, consortium, budget, deadline), each
  paraphrased from the official funder page linked on its card:
  Khalifa Fund (UAE), KFAS Young Researcher and Private Sector
  (Kuwait), Saudi SME Bank co-financing, and Vinnova (Sweden).
- Mark each gate **pass** or **fail**; the card shows pass / fail /
  not-yet and the page shows a live readiness summary.
- Answers go into the URL hash on every tick (no server, no query
  string), so opening a copied link reproduces the result; a legacy
  query link still works as fallback.
- Prints a one-page readiness summary with the official source links.
- Client-side only, no build, no secrets, no paid APIs, no tracking.
  Rendering is textContent-only; only absolute https:// URLs without
  embedded credentials become links; malformed or unknown gate ids and
  verdicts in a shared link are ignored, so a link fails closed.

## Provenance

Gates are seeded ONLY from the live research page
<https://dulabx-company.github.io/research/gcc-eu-eligibility-gate/>
(funder pages read directly, links verified HTTPS 200 on 2026-12-15;
quotations there are verbatim from the linked pages). Where gate text
could not be read back verbatim on 2026-12-15 — Qatar Foundation
Innovation Coupon thresholds, Oman Future Fund, RDIA/KISR/KD Fund —
nothing is asserted: no gates exist here for those funders. No
deadlines are invented; the only duration is Vinnova's quoted 12–24
months. **Not legal or application advice — check the official call.**

## Tests

`node --test tests/` (DOM-stub regression suite: bundled-gate
integrity, safeHref, normalizeGates failing closed, scoring,
rendering, hash sharing, printable summary).

This project is registered in `projects.json` at the labs repo root
(slug `eligibility-gate-checker`, status `alpha`).
