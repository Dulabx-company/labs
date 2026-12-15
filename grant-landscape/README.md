# Grant Landscape Explorer

Browse the ten Gulf and EU grant programmes mapped on the Dulabx research page, narrowed by region or plain-text search, with the eligibility patterns that repeat across borders. Seed for Labs alpha #10.

**What it does:** Lists the research page's "Top 10 programmes for tech teams (2025–2026)" — EIC Accelerator, EIC Pathfinder, EIC Transition, Women TechEU, NTDP, RDIA, QRDI Technology Development Grant, QFTH FinTech Development Grant, MBRIF Innovation Accelerator and the Create AI Agents Championship. Each card shows the programme name, its Gulf/EU region and country, the page's own Budget/Grant or Prize/Financing line quoted verbatim, the page's one-paragraph summary, its deadline-calendar note kept as quoted (no date is invented or computed), and a link labelled with the page's official source. A region selector (All regions, Gulf, EU, plus each country present) and a search box narrow the list — search is case-insensitive over name, country, region, amount, summary and calendar note. Below the list, the six eligibility patterns from the same page (Jurisdiction first, Ownership rules vary, Alignment with national priorities, Stage gates, Local operational commitment, Documentation readiness) are quoted verbatim as a reference panel; no per-programme pattern tags are asserted, because which patterns a given call invokes is for the current call text to say.

**Who it is for:** Tech teams deciding where to look first across Gulf and EU funding — a single honest starting map instead of re-reading the long-form research page card by card, with every figure traceable to its official funder page.

**How it is built:** Plain HTML, CSS and JavaScript (`programmes.js` seed + `explorer.js`). No build step, no server, no API key, no tracking, nothing fetched at runtime. All text renders via `textContent` only — never `innerHTML` — and only absolute `https://` links without embedded credentials (userinfo) become links. The current view (region + search) rides live in the URL hash (`#region=<bucket>&q=<text>`) via `history.replaceState`, so copying the address bar shares exactly what is on screen and a pasted link (or back/forward) re-applies it; malformed encodings, over-long values and unknown keys are ignored safely. **Copy share link** copies the live hash URL, and **Print one-page summary** prints exactly the programmes on screen (same https-only links, honest empty state when nothing matches).

**Tests:** `node --test grant-landscape/tests/` runs the regression tests (seed honesty: exactly the page's ten programmes with safe https official urls and verbatim amounts/summaries, no invented deadlines, six patterns quoted; normalizers drop malformed/duplicate entries; region bucket + country filtering; case-insensitive search; unknown region/search fails honestly empty; textContent-only rendering; shareable hash state round-trip incl. hashchange; printable summary mirrors the visible list).

**Project structure:**
- `index.html` — the explorer page UI
- `programmes.js` — the ten programmes + six patterns, seeded only from `https://dulabx-company.github.io/research/gulf-eu-grant-landscape/` (read 2026-12-15); each entry keeps the page's official https link and verbatim figures
- `explorer.js` — normalization, region/search filtering, hash-state sharing, rendering, print summary
- `tests/grant-landscape.test.js` — regression tests
- `README.md` — this file
- This project is registered in `projects.json` at the labs repo root; the Labs `index.html` loads that file from the parent labs repo root.

**Status:** alpha. The official call text governs — confirm every figure and date on the official page linked from each card, and in the current call, before applying. For the full live dataset use GrantScout.
