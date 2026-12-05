# Grant Proposal Outline Generator

**Status:** alpha  
**Live:** https://dulabx-company.github.io/labs/grant-proposal-outline/

## What it does

Takes a public grant call (from a curated dataset of real calls, or pasted text/URL) and generates a structured proposal outline:

- **Sections** with recommended word counts
- **Required evidence checklist** for each section
- **Evaluation criteria mapping** — what reviewers look for in each section
- **Copy-to-prompt** buttons to paste into an LLM for drafting

## Data sources

All grants are from **public, official sources only**:

- GrantScout dataset (EU Funding & Tenders, UKRI, etc.)
- GCC eligibility checker dataset (Al Jalila, RIA, CMA, CODE/MCIT, etc.)

Every entry has an official `https` source link in the `url` field.

## How to use

1. **Select a call** from the dropdown — 7 real calls are bundled (EU, UK, UAE, Oman, Saudi Arabia).
2. **Or paste** any call text, URL, or description into the textarea.
3. Click **Generate Outline**.
4. Use **Copy section prompt** to get a ready-to-paste prompt for your LLM of choice.

## Templates

The generator detects the call type and applies a tailored template:

| Type | When used | Sections |
|------|-----------|----------|
| `research` | Grants, fellowships, academic calls | 8 sections (abstract, background, objectives, methodology, impact, team, budget, ethics) |
| `innovation` | Sandboxes, commercialisation, startup grants | 8 sections (summary, problem, solution, business model, plan, team, budget, impact) |
| `accelerator` | Accelerator/incubator programmes | 6 sections (snapshot, problem-solution, market, traction, team, accelerator goals) |
| `generic` | Fallback for other calls | 5 sections (summary, description, team, budget, impact) |

## Files

- `index.html` — single-page app (plain HTML/CSS/JS, no build)
- `grants.js` — curated grant call data (7 real calls)
- `README.md` — this file

## Adding more calls

Edit `grants.js` and add objects to `window.GRANT_CALLS` with:
```js
{
  id: "unique-slug",
  title: "Official Call Title",
  funder: "Funder Name",
  region: "EU|UK|UAE|...",
  sectors: ["sector1", "sector2"],
  deadline: "YYYY-MM-DD|rolling",
  url: "https://official-source.example.com",
  summary: "One-paragraph description"
}
```
Run `python3 ../scripts/check.py` from the labs root to validate.

## License

MIT — free to use, adapt, and extend.