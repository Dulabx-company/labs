# Grant Proposal Outline Generator

Turn a public funder call into a structured grant proposal outline you can start writing from.

**What it does:** pick a real public call from the GrantScout dataset — or paste a funder
call / criteria / rubric — and the tool produces three things:

- a sectioned **proposal outline** with suggested word counts and what each section
  should answer,
- a **required evidence & attachments** checklist, assembled by matching the call text
  against common grant requirements (plus the items every application needs),
- an **evaluation-criteria mapping** that pairs each criterion it detects in the call
  with the outline section that should answer it.

A "Copy outline as Markdown" button exports the whole result to the clipboard, a
"Download outline as Markdown" button saves it as a `.md` file (with a header
naming the public call it works from), and a "Print / save as PDF" button gives
you a clean print layout of the result.
The picker filters (region, funder/call name) are shareable too: they live in the
address bar as `?region=` and `?q=` alongside the picked call's `?call=`, a match
count line shows how many calls the current filters leave, and opening a shared
link restores exactly that filtered view.

**Who it is for:** founders, researchers and grant writers who have picked a funder's
call and need a first draft of the structure — before they open the official call page
and confirm its specific rules.

**How it is built:** plain HTML, CSS and JavaScript. No build step, no server, no API
key, no tracking, free on GitHub Pages. The call picker loads the live
GrantScout `grants.json` feed (EU and GCC calls alike) and falls back to a
bundled copy when the feed is unreachable (each entry keeps the official
funder link). The outline, word counts and evidence/criteria lists are transparent
keyword/template logic — a starting point, never invented funder numbers.

**Status:** beta (call picker with region/funder filtering from the live GrantScout feed).

**Project structure:**
- `index.html` — the generator UI
- `outline.js` — outline template, evidence and criteria rules, rendering
- `calls.js` — bundled fallback copy of real public calls generated from GrantScout's public `grants.json`
- `README.md` — this file
