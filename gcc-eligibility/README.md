# GCC Grant Eligibility Checker

Tick the official eligibility criteria for GCC grant programmes against your
situation and see a readiness score, per programme.

- **Programmes:** KFAS Fundamental Research Grant and Industrial Bank of
  Kuwait finance (Kuwait), Khalifa Fund and Future 100 (UAE), Oman Future
  Fund and the Riyada Third Financing Program (Oman), BDB Sanad, Export
  Bahrain Startup Exporter, BDB Riyadat and Export Bahrain Export
  Financing (Bahrain), QDB Direct Financing, QDB Credit Guarantee,
  Qatar Foundation Innovation Coupon, QRDI SBIG and QDB Go Digital
  (Qatar), and the Kafalah Loan Guarantee Program, Monsha'at Tomoh and
  Saudi EXIM Pre-Export Financing (Saudi Arabia) — all already live in
  the GrantScout dataset. **v2 (2026-12-15):** DIFC Innovation Hub and
  in5 Innovation Centres (UAE), RDIA TAQADAM and RDIA SIGP (Saudi
  Arabia), Startup Qatar Investment Program (Qatar), KFAS Applied
  Research Grants and NBK FoundHER (Kuwait), and Riyada Fourth
  Financing for incubated companies (Oman), seeded from the [GCC
  startup eligibility research page](https://dulabx-company.github.io/research/gcc-startup-eligibility/)
  with every official URL re-verified HTTP 200 on 2026-12-15; the
  Khalifa Fund checklist was tightened to its official funding-scheme
  page (100% UAE-national ownership, Abu Dhabi establishment,
  owner/partner aged 18–65) and the QF Innovation Coupon Tier 2
  matching corrected to 25% per that research page.
- **Criteria:** each checklist item is paraphrased from the official funder
  page linked on the card (pages verified HTTP 200 on 2026-12-09; the
  Riyadat, Export Bahrain export-financing, QDB Go Digital, Monsha'at
  Tomoh and Saudi EXIM pre-export pages verified HTTP 200 on 2026-12-12).
  Hard conditions stated on those pages (e.g. the Riyada applicant must be
  an Omani national aged 18–55; international KFAS researchers apply through
  a Kuwaiti institution) are marked as gates — an unticked gate blocks the
  programme regardless of the overall score. Otherwise: all items ticked,
  or at least 60%, reads "likely eligible"; below reads "partly ready".
- **Shareable results:** every tick writes the ticked answers into the
  address bar as a URL hash (one `answers=<programme>:<item indexes>`
  pair per programme) — no submit press needed. Opening that link
  reproduces the same ticks and scores, so a result can be shared
  without an account or a backend. Older query-string links still
  open correctly as a fallback.
- **Printable readiness summary:** **Print one-page summary** prints
  exactly the ticked programmes with their score and any gate items
  still needed, hiding the rest of the page (`@media print`).
- **Honest scope:** programmes whose official pages could not be verified
  (Hub71, Dubai RDI, MBRIF returned 403/no response; MCIT CODE/Nine66 and
  AI Catalyst and MISA Startup Saudi return a bot-block/no response) are
  not listed — an unverified checklist would be invented criteria. The
  Tamkeen SME Fund page returned 403 on 2026-12-15 and the Kuwait
  National Fund homepage states no eligibility conditions, so both stay
  out for the same reason; SIGP nationality/ownership/age rules are not
  published on its page, so its checklist carries no invented gate. This
  tool is guidance only, not application advice; confirm on the official page.

For founders and researchers in the Gulf weighing whether a programme is
worth applying to. Plain HTML/CSS/JS, no build, no accounts, no tracking.
