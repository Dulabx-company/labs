'use strict';
// EU/GCC eligibility gates, seeded ONLY from the verbatim quotes on the
// live research page:
//   https://dulabx-company.github.io/research/gcc-eu-eligibility-gate/
// (funder pages read directly and links verified HTTPS 200 on
// 2026-12-15; quotations there are verbatim from the linked pages).
//
// Every gate below paraphrases text quoted on that page, and `url` is the
// official funder page the quote came from. Nothing else is asserted:
// Qatar Foundation Innovation Coupon thresholds, Oman Future Fund and
// RDIA/KISR/KD Fund gate text could not be read back verbatim on
// 2026-12-15 (see the research page's Honest gaps section), so there are
// deliberately no gates for them here — an unverified gate would be an
// invented criterion. No deadlines are invented either: the only
// duration below is Vinnova's quoted 12-24 months.
//
// `gate` is always the page's hard screen: an applicant who would answer
// "fail" to a gate like these is screened out before substantive review.
// The one exception is the SME Bank limits row, kept as a quoted
// scope-check (the numbers are the funder's own published ones).
//
// Guidance only, not legal or application advice: confirm every gate on
// the official page linked from the card — and in the current call text
// — before applying.
window.ELIG_GATES = [
  // --- Khalifa Fund (UAE): the cleanest statement of the first screen.
  { id: 'khalifa-approved-sector', category: 'eligibility', gate: true,
    text: 'Operate in a sector approved under Khalifa Fund\u2019s policy',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },
  { id: 'khalifa-business-age', category: 'eligibility', gate: true,
    text: 'Meet the required business age (varies by programme; some programmes are open to startups, while others require at least one year of operation)',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },
  { id: 'khalifa-national-ownership', category: 'eligibility', gate: true,
    text: 'Be 100% owned by UAE nationals',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },
  { id: 'khalifa-abu-dhabi-established', category: 'eligibility', gate: true,
    text: 'Be legally established and operating in the Emirate of Abu Dhabi',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },
  { id: 'khalifa-owner-age-no-cases', category: 'eligibility', gate: true,
    text: 'Have an owner/partner aged between 18 and 65 years, with no open court cases',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },
  { id: 'khalifa-msme-size', category: 'eligibility', gate: true,
    text: 'Fall within the micro, small, or medium enterprise (MSME) size classification applicable to the programme',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },
  { id: 'khalifa-credit-financial-compliance', category: 'budget', gate: true,
    text: 'Meet the specific credit, financial, and compliance requirements set for the programme',
    source: 'Khalifa Fund \u2014 Financing Scheme (eligibility checklist)',
    url: 'https://www.khalifafund.ae/services/funding-scheme/' },

  // --- KFAS Young Researcher Grants (Kuwait): age, degree, host.
  { id: 'kfas-young-age-under-33', category: 'eligibility', gate: true,
    text: 'Young Researcher Grants support students, working professionals, and researchers who do not hold a PhD and are under 33 years of age',
    source: 'KFAS \u2014 Young Researcher Grants',
    url: 'https://www.kfas.org.kw/research/grants/Young-Researcher-Grants' },
  { id: 'kfas-young-local-host-mentor', category: 'eligibility', gate: true,
    text: 'The grant is implemented at a local research or academic institution or entity, under the supervision of a qualified mentor (holding a PhD degree or equivalent) at that institution',
    source: 'KFAS \u2014 Young Researcher Grants',
    url: 'https://www.kfas.org.kw/research/grants/Young-Researcher-Grants' },
  { id: 'kfas-young-bachelor-degree', category: 'eligibility', gate: true,
    text: 'Individuals with at least a bachelor\u2019s degree are eligible to apply',
    source: 'KFAS \u2014 Young Researcher Grants',
    url: 'https://www.kfas.org.kw/research/grants/Young-Researcher-Grants' },
  { id: 'kfas-international-via-kuwait', category: 'eligibility', gate: true,
    text: 'Researchers from international academic and research institutes may apply for research grants only through a Kuwaiti institution, and the project must demonstrate substantial collaboration with a Kuwait-based research team',
    source: 'KFAS \u2014 Young Researcher Grants',
    url: 'https://www.kfas.org.kw/research/grants/Young-Researcher-Grants' },

  // --- KFAS Private Sector Co-Funding Grant (Kuwait).
  { id: 'kfas-private-registered-kuwait', category: 'eligibility', gate: true,
    text: 'Be a Kuwait-based private sector entity registered with the Ministry of Commerce and Industry',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },
  { id: 'kfas-private-rd-component', category: 'eligibility', gate: true,
    text: 'Have a clear R&D or technology development component in the proposal',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },
  { id: 'kfas-private-cofund-capacity', category: 'budget', gate: true,
    text: 'Demonstrate financial capability to co-fund a portion of the project',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },
  { id: 'kfas-private-priority-impact', category: 'eligibility', gate: true,
    text: 'Align the project with KFAS priority sectors and demonstrate national or business impact',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },
  { id: 'kfas-private-operational-capacity', category: 'eligibility', gate: true,
    text: 'Have an existing operational capacity to execute the project',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },
  { id: 'kfas-private-eligible-entities', category: 'eligibility', gate: true,
    text: 'Public sector institutions and non-profits are not eligible entities, nor are companies engaged in activities unrelated to R&D or technology transfer',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },
  { id: 'kfas-private-eligible-costs', category: 'budget', gate: true,
    text: 'Budget lines are eligible costs (salaries and wages directly related to project activities, essential equipment and materials, consultancy and technology-transfer costs); general overhead, marketing, legal/compliance, and costs incurred before grant approval are ineligible',
    source: 'KFAS \u2014 Private Sector Projects Co-Funding Grant',
    url: 'https://apply.kfas.org.kw/FormDetails/Index?Id=f75163e4-b3f6-f011-8406-6045bd6a4103' },

  // --- Saudi SME Bank co-financing model: money runs via a partner bank.
  { id: 'sme-bank-partner-bank-portfolio', category: 'budget', gate: true,
    text: 'Access runs through a partner bank\u2019s co-financing portfolio: SME Bank and the partner bank deposit the allocated funds into the portfolio, and the partner bank manages it to finance micro, small, and medium-sized enterprises',
    source: 'SME Bank \u2014 Co-financing Model',
    url: 'https://smebank.gov.sa/en/services/programs/co-financing-model' },
  { id: 'sme-bank-published-limits', category: 'budget', gate: false,
    text: 'The page publishes a maximum financing limit of 15,000,000 and a payment period of up to 5 years \u2014 check the current page/programme against your need',
    source: 'SME Bank \u2014 Co-financing Model',
    url: 'https://smebank.gov.sa/en/services/programs/co-financing-model' },

  // --- Vinnova (Sweden): consortium form, funding-rate cap, duration.
  { id: 'vinnova-consortium-form', category: 'consortium', gate: true,
    text: 'A consortium with at least two participants, of which at least two industrial project partners in the form of a company (academia, institutes, public activities or authorities can also participate)',
    source: 'Vinnova \u2014 Efficient product development of cyber-physical systems (call text)',
    url: 'https://www.vinnova.se/en/calls-for-proposals/advanced-digitalization-industrial-2024-04161/efficient-product-development-of-2026-01892' },
  { id: 'vinnova-funding-rate-cap', category: 'budget', gate: true,
    text: 'The grant may correspond to a maximum of 50 percent of the project\u2019s eligible costs (a maximum of 8 million kronor in funding per project) \u2014 your budget must work at that rate',
    source: 'Vinnova \u2014 Efficient product development of cyber-physical systems (call text)',
    url: 'https://www.vinnova.se/en/calls-for-proposals/advanced-digitalization-industrial-2024-04161/efficient-product-development-of-2026-01892' },
  { id: 'vinnova-duration-12-24-months', category: 'deadline', gate: true,
    text: 'The project duration must be between 12 and 24 months',
    source: 'Vinnova \u2014 Efficient product development of cyber-physical systems (call text)',
    url: 'https://www.vinnova.se/en/calls-for-proposals/advanced-digitalization-industrial-2024-04161/efficient-product-development-of-2026-01892' },
];
