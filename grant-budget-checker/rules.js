'use strict';
// Pre-award grant-budget rules, seeded ONLY from the verbatim quotes on
// the live research page:
//   https://dulabx-company.github.io/research/grant-budget-rules/
// (funder pages read directly and links verified HTTPS 200 on
// 2026-12-15; quotations there are verbatim from the linked pages).
//
// Every rule below paraphrases text quoted on that page, and `url` is
// the official funder page the quote came from. Nothing else is
// asserted: RDIA TAQADAM, KISR PGRP/PDRP and KD Fund budget rules could
// not be verified from that network on 2026-12-15 (see the research
// page's honest data gap), so there are deliberately no rules for
// them — an unverified cap or rate would be an invented criterion.
// No deadlines are asserted either.
//
// `gate` is the page's hard rule: a budget that would answer "fail"
// to one cannot pass that funder's published budget rules. The
// ceiling/limit rows are kept as quoted scope-checks (the numbers are
// the funder's own published ones).
//
// Guidance only, not legal or application advice: the official call
// governs — confirm every rule on the official page linked from the
// card, and in the current call text, before you budget.
window.BUDGET_CALL_TYPES = [
  // --- EU: the budget is governed by the grant agreement.
  { id: 'eu-grant', name: 'EU grant (Horizon / Funding & Tenders)',
    summary: 'Budget categories, estimation and eligibility rules from the EU Online Manual and portal FAQ.',
    rules: [
      { id: 'eu-categories-set', category: 'eligible costs', gate: true,
        text: 'Budget categories are set out in the call conditions and explained in the AGA — Annotated Grant Agreement',
        source: 'EU Funding & Tenders Online Manual V1.3 (budget section)',
        url: 'https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/common/guidance/om_en.pdf' },
      { id: 'eu-detailed-estimate', category: 'eligible costs', gate: true,
        text: 'Budgeted costs are based on a detailed and accurate estimation of your estimated project costs (based on the cost eligibility rules in the Grant Agreement) and include all your estimated costs',
        source: 'EU Funding & Tenders Online Manual V1.3 (budget section)',
        url: 'https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/common/guidance/om_en.pdf' },
      { id: 'eu-keep-estimates', category: 'documentation', gate: true,
        text: 'Keep your estimates on file — you may be required to produce them',
        source: 'EU Funding & Tenders Online Manual V1.3 (budget section)',
        url: 'https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/common/guidance/om_en.pdf' },
      { id: 'eu-eligibility-end', category: 'eligible costs', gate: true,
        text: 'The eligibility of a cost is determined at the end of the project at the submission of the final report — know the rule before you book the cost',
        source: 'EU Funding & Tenders Portal — FAQ',
        url: 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/support/faq/82634' },
      { id: 'eu-equipment-proforma', category: 'eligible costs', gate: true,
        text: 'Check whether equipment can be declared as actual costs on the basis of a pro forma invoice to be funded at 100% (a published portal FAQ question)',
        source: 'EU Funding & Tenders Portal — FAQ',
        url: 'https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/support/faq/82634' },
    ] },

  // --- Gulf: Social Development Bank facility ceilings.
  { id: 'sdb-facility', name: 'Social Development Bank facility (Saudi)',
    summary: 'Published ceilings per SDB product, quoted on the research page from the SDB facilities page.',
    rules: [
      { id: 'sdb-excellence-ceiling', category: 'ceiling', gate: false,
        text: 'Excellence facility: finances up to 4 million for innovative or technical projects with an investment cost of up to 12 million, with a grace period of up to two years and a repayment period of up to eight years with monthly installments — check your project fits that product',
        source: 'Social Development Bank — Facilities & Financing',
        url: 'https://www.sdb.gov.sa/en/facilities-financing' },
      { id: 'sdb-entrepreneur-range', category: 'ceiling', gate: false,
        text: 'Entrepreneur financing runs from 50,000 SAR and reaches up to 500,000 SAR — check your need fits that range',
        source: 'Social Development Bank — Facilities & Financing',
        url: 'https://www.sdb.gov.sa/en/facilities-financing' },
      { id: 'sdb-it-cap', category: 'ceiling', gate: false,
        text: 'The IT product is capped at 8.5 million SAR — check your project fits under that cap',
        source: 'Social Development Bank — Facilities & Financing',
        url: 'https://www.sdb.gov.sa/en/facilities-financing' },
    ] },

  // --- Gulf: SME Bank co-financing through a partner bank.
  { id: 'sme-cofinancing', name: 'SME Bank co-financing (Saudi)',
    summary: 'The co-financing model runs through a partner bank portfolio, with a published maximum limit.',
    rules: [
      { id: 'sme-partner-bank-portfolio', category: 'co-financing', gate: true,
        text: 'Access runs through a partner bank: a dedicated portfolio is created for the programme in the partner bank, and the partner bank manages the portfolio and utilizes these funds directly to finance micro, small, and medium-sized enterprises',
        source: 'SME Bank — Co-financing Model',
        url: 'https://smebank.gov.sa/en/services/programs/co-financing-model' },
      { id: 'sme-max-limit', category: 'ceiling', gate: false,
        text: 'Maximum financing limit of 15,000,000 with a payment period of up to 5 years — check the current page/programme against your need',
        source: 'SME Bank — Co-financing Model',
        url: 'https://smebank.gov.sa/en/services/programs/co-financing-model' },
    ] },

  // --- Nordics: Vinnova's published overhead rule.
  { id: 'vinnova', name: 'Vinnova (Sweden)',
    summary: 'Indirect-cost cap and consulting-cost rule published in Vinnova\u2019s budgeting terms.',
    rules: [
      { id: 'vinnova-overhead-cap', category: 'eligible costs', gate: true,
        text: 'Indirect (overhead) costs may amount to a maximum of 30% of eligible personnel costs, and must be substantiated with a calculation based on real costs (it is not a template)',
        source: 'Vinnova — Things to think about before budgeting and accounting',
        url: 'https://www.vinnova.se/en/apply-for-funding/rules-for-our-funding/terms-and-conditions-for-our-funding/things-to-think-about-before-budgeting-and-reporting/' },
      { id: 'vinnova-consulting-stated', category: 'eligible costs', gate: true,
        text: 'Consulting costs must be stated in the proposal to be eligible for support',
        source: 'Vinnova — Things to think about before budgeting and accounting',
        url: 'https://www.vinnova.se/en/apply-for-funding/rules-for-our-funding/terms-and-conditions-for-our-funding/things-to-think-about-before-budgeting-and-reporting/' },
    ] },
];
