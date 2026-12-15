'use strict';
// Gulf + EU grant programmes, seeded ONLY from the live research page:
//   https://dulabx-company.github.io/research/gulf-eu-grant-landscape/
// ("Top 10 programmes for tech teams (2025-2026)" — read 2026-12-15).
//
// Every entry below paraphrases text on that page and keeps the page's own
// official https link as `url` and `source`. Nothing else is asserted: no
// deadline is invented (the page's calendar rows are kept as a quoted
// `calendarNote`, not rewritten into a computed date), and no programme
// budget/grant figure is added that the page does not state — the figure
// kept is the page's own "Budget / Grant" line, quoted verbatim.
// EIC links (2026-12-15 fix): the old eic.ec.europa.eu/eic-<slug> urls 404;
// the official pages now live under /eic-funding-opportunities/<slug>_en
// (verified HTTP 200 with the programme title on each).
//
// The page also states six eligibility patterns that repeat across
// borders; those live in ELIGIBILITY_PATTERNS below (quoted verbatim) as a
// reference panel. No per-programme pattern tags are asserted \u2014 which
// patterns a given call invokes is for the current call text to say.
// Guidance only: the official call text governs \u2014 confirm every figure
// on the official page before applying.
window.LANDSCAPE_PROGRAMMES = [
  { id: 'eic-accelerator', name: 'EIC Accelerator', region: 'EU',
    country: 'EU',
    amount: 'Budget: \u20ac634M (2025) | Grant: below \u20ac2.5M + investment up to \u20ac10M',
    summary: 'Flagship EU programme for deep-tech SMEs. Open call (continuous short applications; full proposal cut-offs: 12 Mar 2025, 1 Oct 2025) plus five thematic Challenges (Generative AI, Advanced Materials, Space Robotics, Biotech Food, Future Mobility). Grant-only or blended finance. TRL 5\u20138.',
    calendarNote: '12 Mar 2025 and 01 Oct 2025 full-proposal cut-offs; short apps continuous (page calendar table)',
    source: 'eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en',
    url: 'https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en' },
  { id: 'eic-pathfinder', name: 'EIC Pathfinder', region: 'EU',
    country: 'EU',
    amount: 'Budget: \u20ac262M (2025) | Grant: up to \u20ac4M',
    summary: 'Early-stage breakthrough research (TRL 1\u20134). Pathfinder Open (deadline 21 May 2025) and four Challenges (deadline 29 Oct 2025). For multi-disciplinary teams \u2014 universities, research orgs, and companies. 100% funding rate.',
    calendarNote: '21 May 2025 Pathfinder Open; 29 Oct 2025 Pathfinder Challenges (page calendar table)',
    source: 'eic.ec.europa.eu/eic-funding-opportunities/eic-pathfinder_en',
    url: 'https://eic.ec.europa.eu/eic-funding-opportunities/eic-pathfinder_en' },
  { id: 'eic-transition', name: 'EIC Transition', region: 'EU',
    country: 'EU',
    amount: 'Budget: \u20ac98M (2025) | Grant: up to \u20ac2.5M',
    summary: 'Validates tech from Pathfinder/ERC PoC/H2020 projects and builds commercialisation plans. Open call deadline 17 Sep 2025. For spin-outs and SMEs ready to de-risk towards market.',
    calendarNote: '17 Sep 2025 open call deadline (page calendar table)',
    source: 'eic.ec.europa.eu/eic-funding-opportunities/eic-transition_en',
    url: 'https://eic.ec.europa.eu/eic-funding-opportunities/eic-transition_en' },
  { id: 'women-techeu', name: 'Women TechEU', region: 'EU',
    country: 'EU',
    amount: 'Grant: \u20ac75k non-dilutive + 6-month programme',
    summary: 'Early-stage women-led deep-tech startups (EU/Associated Countries). 160 companies per edition. 40% reserved for widening regions. Next edition 2026\u20132028.',
    calendarNote: '2026\u20132028 next edition (page calendar table)',
    source: 'womentecheurope.eu',
    url: 'https://womentecheurope.eu/' },
  { id: 'ntdp', name: 'NTDP \u2014 National Technology Development Program', region: 'Gulf',
    country: 'Saudi Arabia',
    amount: 'Grant: up to SAR 150k (MVPLab) + hiring/relocation incentives',
    summary: 'Saudi entity required (\u22651 yr commercial registration). Deep-tech focus. Relocate track offers negotiated packages up to ~USD 1.4M for companies opening a Saudi hub. Tamkeen incentives for Saudi technical staff.',
    calendarNote: 'Rolling 2025, multiple calls (page calendar table)',
    source: 'monshaat.gov.sa',
    url: 'https://www.monshaat.gov.sa/en/programs/national-technology-development-programme-ntdp' },
  { id: 'rdia', name: 'RDIA \u2014 Saudi Innovation Grants', region: 'Gulf',
    country: 'Saudi Arabia',
    amount: 'Grant: up to SAR 4M per project',
    summary: 'National funder for startups and SMEs. Four priority areas. Requires Saudi commercial registration; majority Saudi ownership typical for flagship tracks. Calls cycle throughout the year.',
    calendarNote: 'Rolling 2025, multiple calls (page calendar table)',
    source: 'rdia.gov.sa',
    url: 'https://www.rdia.gov.sa/en/' },
  { id: 'qrdi-tdg', name: 'QRDI Technology Development Grant', region: 'Gulf',
    country: 'Qatar',
    amount: 'Grant: co-funding up to QAR 10M per project',
    summary: 'Qatar-headquartered entities with local operations/leadership. Larger applied R&D projects creating new products, processes or services. Co-funded by QRDI with company cost-share. Different from SBIG (the phased programme at QAR 800K / QAR 2.2M).',
    calendarNote: 'Rolling 2025, multiple calls (page calendar table)',
    source: 'qrdi.qa',
    url: 'https://qrdi.qa/' },
  { id: 'qfth-fintech', name: 'FinTech Development Grant \u2014 QFTH', region: 'Gulf',
    country: 'Qatar',
    amount: 'Grant: milestone-linked co-funding up to QAR 1.5M',
    summary: 'Qatar FinTech Hub / Qatar Development Bank. Fintech startups with Qatar entity or clear relocation plan. Open application window.',
    calendarNote: 'Dec 2025 cycle deadline (page calendar table)',
    source: 'fintech.qa/en',
    url: 'https://fintech.qa/en' },
  { id: 'mbrif', name: 'MBRIF Innovation Accelerator', region: 'Gulf',
    country: 'UAE',
    amount: 'Financing: guarantee-backed bank lending (non-dilutive) + accelerator programme',
    summary: 'Mohammed Bin Rashid Innovation Fund (Ministry of Finance). UAE entity required. No cash grant directly; unlocks bank lending via government-backed guarantees. Over 170 innovative startups supported; AED 43M+ in guarantees issued; AED 2.8B+ financing secured by members across 12 cohorts.',
    calendarNote: 'No fixed date stated on the page; check the official page for the current cohort',
    source: 'mof.gov.ae (MBRIF partner page)',
    url: 'https://mof.gov.ae/en/about-us/our-partners/mohammed-bin-rashid-innovation-fund/' },
  { id: 'create-ai-agents', name: 'Create AI Agents Championship', region: 'Gulf',
    country: 'UAE',
    amount: 'Prize: USD 150k per category winner (4 categories)',
    summary: 'Dubai Chamber of Digital Economy. Global competition \u2014 UAE residents and international teams expanding to the region. AI agents focus. Total prize pool exceeding AED 2.5M.',
    calendarNote: 'No fixed date stated on the page; check the official page for the current edition',
    source: 'dubaichamberdigital.com (Create AI Agents)',
    url: 'https://www.dubaichamberdigital.com/en/create-ai-agents' },
];

window.ELIGIBILITY_PATTERNS = [
  { id: 'jurisdiction', title: 'Jurisdiction first',
    text: 'Almost every Gulf programme requires a locally registered entity (mainland or free zone). EU programmes require an EU/Associated Country entity. The entity must trade locally \u2014 a shell company won\u2019t pass due diligence.' },
  { id: 'ownership', title: 'Ownership rules vary',
    text: 'Saudi flagship tracks (Monsha\u2019at, SVC, NDF) typically require majority Saudi/GCC ownership. UAE and Bahrain are more open \u2014 fully foreign-owned free-zone entities can access Hub71, Khalifa Fund, Dubai SME, and Tamkeen. Qatar requires a Qatar link (entity, partner, or research value).' },
  { id: 'priorities', title: 'Alignment with national priorities',
    text: 'Agencies fund activities that serve stated priorities: AI, space, biotech, fintech, food security, water, energy transition, manufacturing localisation. Your application must map your work to their language \u2014 job creation, export revenue, technology transfer, IP retention.' },
  { id: 'stage', title: 'Stage gates',
    text: 'Grants target specific TRL/stage windows: idea/PoC (Innovation Coupon Qatar, Tier 1), MVP/prototype (NTDP MVPLab, QRDI Phase 1), scale-up (EIC Accelerator, NTDP Relocate, Startup Qatar GROW). Applying to the wrong stage wastes months.' },
  { id: 'local-commitment', title: 'Local operational commitment',
    text: 'Foreign founders: a sales-only pitch fails. You need a Saudi person accountable for delivery, a UAE founder relocating long-term, or a Qatar partner embedded in the technical plan. The residency layer (UAE Golden Visa, Saudi Premium Residency) often unlocks the funding layer.' },
  { id: 'docs', title: 'Documentation readiness',
    text: 'Commercial register, audited financials, pitch deck, business plan mirroring programme KPIs, team CVs, IP evidence. Programmes that use lump-sum funding (EU EIC 2025: 35%+ of budget) reduce reporting but raise the bar on upfront planning.' },
];
