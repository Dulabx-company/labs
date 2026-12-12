'use strict';
// GCC eligibility checklists, sourced from the official funder pages.
//
// Every programme below already lives in the GrantScout dataset
// (data/gulf/<id>.json). The checklist items are paraphrases of criteria
// stated on the official page linked in `url` — fetched and verified
// HTTP 200 on 2026-12-09 (Bahrain/Qatar/Saudi entries first added then);
// the Riyadat, Export Bahrain export-financing, QDB Go Digital,
// Monsha'at Tomoh and Saudi EXIM pre-export entries below were fetched
// and verified HTTP 200 on 2026-12-12. Where a page states a hard gate
// (e.g. applicant nationality, applying through a local institution),
// the item is marked gate:true so one "no" blocks the programme
// outright; everything else counts toward the readiness score. Nothing
// here is legal or application advice: confirm against the official
// page before applying.
//
// Programmes whose official pages could not be verified (Hub71, Dubai
// RDI, MBRIF returned 403/000 to a plain fetch; MCIT's CODE/Nine66 and
// AI Catalyst pages and the MISA Startup Saudi page return a bot-block
// / no response to a plain fetch) are deliberately absent — an
// unverified checklist would be invented criteria.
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
  {
    id: 'bdb-sanad-financing',
    title: 'BDB SME Financing Scheme (Sanad)',
    funder: 'Bahrain Development Bank',
    region: 'Bahrain',
    deadline: 'rolling',
    url: 'https://www.bdb-bh.com/financial-services/sanad-financing/',
    checklist: [
      { text: 'The business is a registered SME in Bahrain with a valid Commercial Registration (CR)', gate: true },
      { text: 'The CR has been in operation for at least 36 months', gate: true },
      { text: 'The financing is working capital (salaries, rent, inventory, supplier payments, day-to-day expenses)', gate: false },
      { text: 'You can provide the documents BDB lists for assessment (CR, owner ID, financial and bank statements)', gate: false },
    ],
  },
  {
    id: 'export-bahrain-startup-exporter',
    title: 'Export Bahrain Startup Exporter Solution',
    funder: 'Export Bahrain',
    region: 'Bahrain',
    deadline: 'rolling',
    url: 'https://export.bh/our-solutions/',
    checklist: [
      { text: 'The business is a startup, SME or micro-business exporting abroad for the first time, or adding a new product/service line', gate: false },
      { text: 'The business is set up to export a product or service made in Bahrain', gate: false },
    ],
  },
  {
    id: 'bdb-riyadat-women-business-finance',
    title: 'Women Business Finance Scheme Riyadat',
    funder: 'Bahrain Development Bank',
    region: 'Bahrain',
    deadline: 'rolling',
    url: 'https://www.bdb-bh.com/financial-services/women-business-finance-scheme-riyadat/',
    checklist: [
      { text: 'The business is Bahraini woman-owned (at least 51% Bahraini women owned, with an active CR)', gate: true },
      { text: 'The financing develops the business (machinery, raw materials, marketing/branding, expansion, audit/accounting services; not construction)', gate: false },
      { text: 'The business is in a focus sector: financial services, ICT, telecom, gaming, manufacturing, renewables, logistics, creative industries, tourism, education or healthcare', gate: false },
      { text: 'You can set out how the business creates skilled jobs for Bahrainis, adds capital to the economy, or earns from exports', gate: false },
    ],
  },
  {
    id: 'export-bahrain-export-financing',
    title: 'Export Bahrain Export Financing',
    funder: 'Export Bahrain',
    region: 'Bahrain',
    deadline: 'rolling',
    url: 'https://export.bh/our-solutions/export-financing/',
    checklist: [
      { text: 'The business is a viable exporter with an approved export deal or contract to finance', gate: false },
      { text: 'The financing bridges an export financing gap (short-term financing or financial instruments via partner banks)', gate: false },
      { text: 'The liquidity covers input costs of processing the export transaction', gate: false },
    ],
  },
  {
    id: 'qdb-direct-financing',
    title: 'QDB Direct Financing and Advisory',
    funder: 'Qatar Development Bank',
    region: 'Qatar',
    deadline: 'rolling',
    url: 'https://www.qdb.qa/Financing-And-Funding/Direct-Financing',
    checklist: [
      { text: 'The application is submitted under the ownership of a Qatari citizen (Qatari ID)', gate: true },
      { text: 'The company is headquartered in Qatar and complies with Qatari commercial companies law', gate: true },
      { text: 'The project is in a sector QDB supports: manufacturing, education, healthcare, services, agriculture, livestock or fisheries', gate: false },
      { text: 'You can provide a feasibility study for the project to be financed', gate: false },
    ],
  },
  {
    id: 'qdb-credit-guarantee-program',
    title: 'QDB Credit Guarantee Program (formerly Al-Dhameen)',
    funder: 'Qatar Development Bank',
    region: 'Qatar',
    deadline: 'rolling',
    url: 'https://www.qdb.qa/Financing-And-Funding/Credit-Guarantees',
    checklist: [
      { text: 'The business is Qatar-based (the programme guarantees Qatar-based businesses via partner financial institutions)', gate: true },
      { text: 'The financing covers opex (working capital, bonds) or capex (assets, project finance) through a partner financial institution', gate: false },
      { text: 'You are applying through a partner financial institution, not QDB directly (QDB guarantees the lender)', gate: false },
    ],
  },
  {
    id: 'qf-innovation-coupon',
    title: 'Innovation Coupon (Qatar Foundation RDI)',
    funder: 'Qatar Foundation — Research, Development and Innovation',
    region: 'Qatar',
    deadline: 'rolling',
    url: 'https://www.qf.org.qa/innovation-coupon',
    checklist: [
      { text: 'As an SME you are a registered entity headquartered in Qatar', gate: false },
      { text: 'At least 20% of the company is owned by a Qatari individual or entity', gate: false },
      { text: 'The company has no more than 100 employees', gate: false },
      { text: 'You have matched the tier funding requirement (Tier 2: 20% matching; Tier 3: 50% matching)', gate: false },
      { text: 'No large or government shareholder holds 50% or more, and the company is not listed on Qatar Stock Exchange', gate: false },
    ],
  },
  {
    id: 'qrdi-small-business-innovation-grant',
    title: 'QRDI Small Business Innovation Grant (SBIG)',
    funder: 'Qatar Research, Development and Innovation Council',
    region: 'Qatar',
    deadline: 'rolling',
    url: 'https://innolight.qrdi.org.qa/opportunities/p/101',
    checklist: [
      { text: 'The holding company is based in Qatar with majority ownership by Qatar citizens/residents', gate: true },
      { text: 'The SME has fewer than 250 employees', gate: true },
      { text: 'Annual revenues are under QAR 100 million', gate: true },
      { text: 'The project accelerates development/commercialization of a technology, product or process in a priority area (health, logistics, smart cities, creative industries, digital tech)', gate: false },
    ],
  },
  {
    id: 'qdb-go-digital-program',
    title: 'QDB Go Digital Program and Digital Transformation Grant',
    funder: 'Qatar Development Bank',
    region: 'Qatar',
    deadline: 'rolling',
    url: 'https://www.qdb.qa/develop-your-business/advisory-services/go-digital-program',
    checklist: [
      { text: 'The company is Qatar-based', gate: true },
      { text: 'You can provide a valid Commercial Registration (CR), owner/partner IDs, audited financial statements for the last fiscal year, and a company profile', gate: false },
      { text: 'The company will complete the digital readiness assessment (SIRI for manufacturing, or the digital maturity assessment for services)', gate: false },
      { text: 'The transformation covers eligible costs (software licences, hardware, integration, staff training, technical support)', gate: false },
    ],
  },
  {
    id: 'kafalah-loan-guarantee',
    title: 'Kafalah Loan Guarantee Program',
    funder: 'Small and Medium Enterprises Bank (SME Bank)',
    region: 'Saudi Arabia',
    deadline: 'rolling',
    url: 'https://www.smebank.gov.sa/en/services/programs/loan-guarantee',
    checklist: [
      { text: 'The applicant is a micro, small or medium enterprise (guarantees are for SMEs via participating financing entities)', gate: true },
      { text: 'You are applying through a participating financing entity (the guarantee backs the lender, not a direct loan)', gate: false },
      { text: 'The financing fits a listed product sector (Regular, Non-Profit, Export, Entertainment, Cultural, Consulting, or other listed products)', gate: false },
    ],
  },
  {
    id: 'monshaat-tomoh-fast-growing-smes',
    title: 'Tomoh - Fast-growing SMEs Services',
    funder: "Small and Medium Enterprises General Authority (Monsha'at)",
    region: 'Saudi Arabia',
    deadline: 'rolling',
    url: 'https://www.monshaat.gov.sa/en/node/12842',
    checklist: [
      { text: 'The enterprise is Saudi', gate: true },
      { text: 'The enterprise owner has an active Absher account', gate: true },
      { text: 'The enterprise is small or medium-sized under Monshaat definition', gate: true },
      { text: 'The enterprise shows rapid growth (revenue or employee growth of 20% or more for three consecutive years; financial data provided, treated confidentially)', gate: false },
    ],
  },
  {
    id: 'saudi-exim-pre-export-financing',
    title: 'Saudi EXIM Bank Pre-Export Financing',
    funder: 'Saudi Export-Import Bank (Saudi EXIM Bank)',
    region: 'Saudi Arabia',
    deadline: 'rolling',
    url: 'https://saudiexim.gov.sa/en/FinServices/Pages/Pre-Export-Financing.aspx',
    checklist: [
      { text: 'You have signed a purchase order with an international buyer', gate: false },
      { text: 'The financing buys production inputs for manufacturing and executing the export order (disbursed directly to suppliers against purchase orders and supplier invoices)', gate: false },
      { text: 'You assign the export proceeds to Saudi EXIM (the buyer pays Saudi EXIM, which remits the balance to you)', gate: false },
      { text: 'The ask fits the limit: up to 90% of supplier invoice value, short-term facility', gate: false },
    ],
  },
];
