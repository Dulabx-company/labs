'use strict';
// GCC eligibility checklists, sourced from the official funder pages.
//
// Every programme below already lives in the GrantScout dataset
// (data/gulf/<id>.json). The checklist items are paraphrases of criteria
// stated on the official page linked in `url` — fetched and verified
// HTTP 200 on 2026-12-09. Where a page states a hard gate (e.g. applicant
// nationality, applying through a local institution), the item is marked
// gate:true so one "no" blocks the programme outright; everything else
// counts toward the readiness score. Nothing here is legal or application
// advice: confirm against the official page before applying.
//
// Programmes whose official pages could not be verified (Hub71, Dubai
// RDI, MBRIF returned 403/000 to a plain fetch) are deliberately absent —
// an unverified checklist would be invented criteria.
window.GCC_PROGRAMMES = [
  {
    id: 'kfas-fundamental-research-grant',
    title: 'KFAS Fundamental Research Grant',
    funder: 'Kuwait Foundation for the Advancement of Sciences (KFAS)',
    region: 'Kuwait',
    deadline: '2026-12-15',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=fd5163e4-b3f6-f011-8406-6045bd6a4103',
    checklist: [
      { text: 'The project is curiosity-driven fundamental research advancing scientific knowledge', gate: false },
      { text: 'The project sits in a priority domain: health, STEAM education, energy, environment, food & water security, or future economies', gate: false },
      { text: 'International researchers apply through a Kuwaiti institution', gate: true },
    ],
  },
  {
    id: 'ibk-industrial-finance',
    title: 'Industrial Bank of Kuwait Industrial and Small Enterprises Finance',
    funder: 'Industrial Bank of Kuwait',
    region: 'Kuwait',
    deadline: 'rolling',
    url: 'https://www.ibkuwt.com/en/',
    checklist: [
      { text: 'The financing is for establishing, expanding or modernizing an industrial sector project', gate: false },
      { text: 'Or it finances a small industry, handicraft or commercial services enterprise', gate: false },
    ],
  },
  {
    id: 'khalifa-fund',
    title: 'Khalifa Fund for Enterprise Development',
    funder: 'Khalifa Fund',
    region: 'UAE',
    deadline: 'rolling',
    url: 'https://www.khalifafund.ae/',
    checklist: [
      { text: 'The business is an Emirati-owned SME (Khalifa Fund funds eligible Emirati-owned SMEs)', gate: true },
      { text: 'You are an Emirati entrepreneur, business owner or professional based in Abu Dhabi/UAE', gate: false },
    ],
  },
  {
    id: 'future100-uae',
    title: 'Future 100 Initiative',
    funder: 'Ministry of Economy and Tourism / Government Development and the Future Office',
    region: 'UAE',
    deadline: 'rolling',
    url: 'https://www.future100.ae/',
    checklist: [
      { text: 'The company is a UAE startup in a future-economy sector (AI, biotech, fintech, space, blockchain, sustainability)', gate: false },
      { text: 'The company welcomes evaluation by the initiative partners for the Top 100 listing', gate: false },
    ],
  },
  {
    id: 'oman-future-fund',
    title: 'Oman Future Fund',
    funder: 'Oman Investment Authority',
    region: 'Oman',
    deadline: 'rolling',
    url: 'https://www.fm.gov.om/en/953/',
    checklist: [
      { text: 'The project is in a target sector: tourism, industry, green energy, ICT, ports/logistics, mining, fisheries or agriculture', gate: false },
      { text: 'The project brings value to Oman (jobs, local raw materials, local product)', gate: false },
      { text: 'The ask fits the fund: up to 40% of project capital, private-sector led', gate: false },
    ],
  },
  {
    id: 'oman-sme-third-financing-working-capital',
    title: 'Third Financing Program - Working Capital and Fixed Assets (Riyada)',
    funder: 'Small and Medium Enterprises Development Authority (Riyada)',
    region: 'Oman',
    deadline: 'rolling',
    url: 'https://www.sme.gov.om/en/funding-programs-related-to-the-authority-desc/?ID=2',
    checklist: [
      { text: 'The applicant is an Omani national aged 18-55 at application', gate: true },
      { text: 'The project is an existing SME in manufacturing, technology, natural resources, commercial or service activity', gate: false },
      { text: 'The applicant commits to full-time project management (or a full-time partner)', gate: false },
      { text: 'The financing is for working capital or fixed assets within the programme limit', gate: false },
    ],
  },
];
