'use strict';
// AI Startup Funding Matcher (Dulabx Labs alpha).
// Input: AI startup profile (country, stage, one-line focus).
// Output: GCC programmes from the Dulabx research page
// https://dulabx-company.github.io/research/gcc-funding-guide-for-ai-startups/
// each with a quoted clause from that page and its official https source.
// Guidance only — the official call text governs.

const COUNTRIES = ['UAE', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Bahrain', 'Oman'];
const STAGES = [
  { id: 'poc', label: 'Idea / PoC' },
  { id: 'mvp', label: 'MVP' },
  { id: 'scaleup', label: 'Scale-up' }
];

// Every quote is taken verbatim from the research page; urls are its official links.
const PROGRAMMES = [
  { id: 'dcai', name: 'DCAI Accelerator — Agentic AI for Government Services', country: 'UAE', type: '2-week in-residence build sprints with Dubai government entities', amount: '0% equity; flights and accommodation for up to two team members covered', stages: ['mvp', 'scaleup'], keywords: ['agentic', 'government', 'public sector', 'ai'], quote: 'accelerator cycles for companies building, deploying, or enabling agentic AI — systems that pursue goals across multiple steps, choose and call tools, and adapt with limited human intervention', url: 'https://www.dubaifuture.ae/dcai-accelerators/application/' },
  { id: 'sdaia', name: 'SDAIA — The Catalyst Initiative', country: 'Saudi Arabia', type: 'Data & AI startup grant', amount: '150,000 SAR from NTDP', stages: ['mvp', 'scaleup'], keywords: ['data', 'ai', 'innovation'], quote: 'empower startups in data and AI by fostering innovation, accelerating growth, and connecting them with expertise, resources, strategic partnerships, and investment opportunities', url: 'https://sdaia.gov.sa/en/Investment/Pages/BusinessAccelerators.aspx' },
  { id: 'sigp', name: 'RDIA Saudi Innovation Grants Program (SIGP)', country: 'Saudi Arabia', type: 'Innovation grant for Saudi SMEs', amount: 'up to 4,000,000 SAR per project, non-dilutive, no IP transfer', stages: ['mvp', 'scaleup'], keywords: ['health', 'sustainability', 'energy', 'water', 'food', 'future economies'], quote: 'Four focus areas: Health & Wellness, Sustainability & Essential Needs, Energy & Industrial, Economies of the Future', url: 'https://saudiminds.rdia.gov.sa/account/sigp-about' },
  { id: 'ntdp-mvplab', name: 'NTDP MVPLab', country: 'Saudi Arabia', type: 'MVP / feasibility grant', amount: 'up to 150,000 SAR; workspace, mentorship, training', stages: ['poc', 'mvp'], keywords: ['mvp', 'feasibility', 'data', 'tech'], quote: 'grant for entrepreneurs who have completed the MVP stage or have a feasibility study', url: 'https://ntdp.mcit.gov.sa/mvplab' },
  { id: 'hub71', name: 'Hub71 Access Programme', country: 'UAE', type: '12-month Abu Dhabi establishment programme', amount: 'AED 250,000 in-kind + AED 250,000 cash for equity via SAFE; up to AED 250,000 top-up', stages: ['mvp', 'scaleup'], keywords: ['pre-seed', 'series a', 'scale', 'ai'], quote: '12-month programme for pre-seed to Series A startups establishing operations in Abu Dhabi', url: 'https://www.hub71.com/program/access-programme' },
  { id: 'dfa', name: 'Dubai Future Accelerators', country: 'UAE', type: '0% equity government challenge pilot', amount: 'flights & accommodation for 2 team members covered', stages: ['mvp', 'scaleup'], keywords: ['pilot', 'government', 'challenge', 'agentic', 'ai'], quote: 'Startups apply to prespecified challenges set by Dubai government entities. Selected teams co-create a pilot over a multi-week cohort in Dubai', url: 'https://www.dubaifuture.ae/initiatives/future-design-and-acceleration/dubai-future-accelerators/how-it-works/' },
  { id: 'startup-qatar', name: 'Startup Qatar Investment Program — START / GROW', country: 'Qatar', type: 'Equity investment programme (QDB)', amount: 'START up to USD 1.1M; GROW up to USD 5.5M, milestone-tranched', stages: ['mvp', 'scaleup'], keywords: ['ai', 'ml', 'saas', 'fintech', 'healthtech', 'cybersecurity', 'iot', 'robotics'], quote: 'Priority sectors include AI & ML, B2B SaaS, FinTech, HealthTech, Cybersecurity, IoT & Big Data, Robotics & Drones', url: 'https://www.qdb.qa/Financing-And-Funding/Equity-And-Investment/Startup-Qatar-Investment-Program' },
  { id: 'qrdi', name: 'QRDI Innovation Piloting Grant / Qatar Open Innovation Grant', country: 'Qatar', type: 'Tech piloting & adoption calls (Innolight)', amount: 'IPG up to QAR 365,000 / 1 year; QOI up to QAR 550,000 / 1 year demo/PoC', stages: ['poc', 'mvp'], keywords: ['innovation', 'government', 'demo', 'poc', 'ai'], quote: 'Both target Qatar-based startups and SMEs', url: 'https://innolight.qrdi.org.qa/opportunities/p' },
  { id: 'mbrif', name: 'MBRIF Accelerator & Guarantee Scheme', country: 'UAE', type: 'Zero-equity accelerator + government-backed loan guarantees', amount: 'zero equity, no fees; gov-backed loan guarantees via Emirates Development Bank', stages: ['mvp', 'scaleup'], keywords: ['innovation', 'debt', 'scale', 'ai'], quote: 'Accelerator offers personalized, no-cost, no-equity support', url: 'https://mbrif.ae/accelerator-2/' },
  { id: 'future100', name: 'Future 100', country: 'UAE', type: 'National listing & acceleration (UAE Ministry of Economy)', amount: 'listing, acceleration and partner access', stages: ['mvp', 'scaleup'], keywords: ['ai', 'blockchain', 'iot', 'robotics', 'web3'], quote: 'Future technologies include AI-based Service Optimization, Blockchain, IoT, Robotics, Web 3.0', url: 'https://www.future100.ae/' },
  { id: 'tamkeen', name: 'Tamkeen Digital Enablement & AI Program', country: 'Bahrain', type: 'SME digital enablement grant', amount: 'up to 50% of eligible costs for digital tools, on reimbursement basis', stages: ['poc', 'mvp'], keywords: ['digital', 'tools', 'sme', 'transformation'], quote: 'Support on reimbursement after successful implementation and 3 months of utilization', url: 'https://tamkeen.bh/en/programs/digital-enablement/' },
  { id: 'kfas', name: 'KFAS Applied Research Grant', country: 'Kuwait', type: 'Non-dilutive applied research grant', amount: 'non-dilutive applied research grant (call 15 Sep–15 Dec 2026)', stages: ['mvp', 'scaleup'], keywords: ['research', 'health', 'energy', 'environment', 'food', 'water', 'education', 'future economies'], quote: 'Priority domains: future economies, health, energy, environment, food & water security, STEAM education', url: 'https://www.kfas.org.kw/research/grants/Applied-Research-Grants' }
];

function normalise(profile) {
  const stageIds = STAGES.map(s => s.id);
  return {
    country: COUNTRIES.includes(profile.country) ? profile.country : '',
    stage: stageIds.includes(profile.stage) ? profile.stage : '',
    focus: String(profile.focus || '').toLowerCase()
  };
}

function matchProgrammes(profile) {
  const p = normalise(profile || {});
  return PROGRAMMES.filter(prog =>
    (!p.country || prog.country === p.country) &&
    (!p.stage || prog.stages.includes(p.stage))
  ).map(prog => ({
    ...prog,
    hits: p.focus ? prog.keywords.filter(k => p.focus.includes(k)) : []
  })).sort((a, b) => b.hits.length - a.hits.length);
}

// Hash state: #c=<country>&s=<stage>&f=<focus> (malformed values are dropped).
function parseHash(hash) {
  const out = { country: '', stage: '', focus: '' };
  String(hash || '').replace(/^#/, '').split('&').forEach(pair => {
    const i = pair.indexOf('=');
    if (i < 0) return;
    const key = pair.slice(0, i);
    const val = decodeURIComponent(pair.slice(i + 1));
    if (key === 'c' && COUNTRIES.includes(val)) out.country = val;
    if (key === 's' && STAGES.some(s => s.id === val)) out.stage = val;
    if (key === 'f' && val.length <= 200) out.focus = val;
  });
  return out;
}

function writeHash(profile) {
  const p = normalise(profile || {});
  const parts = [];
  if (p.country) parts.push('c=' + encodeURIComponent(p.country));
  if (p.stage) parts.push('s=' + p.stage);
  if (p.focus) parts.push('f=' + encodeURIComponent(p.focus));
  return parts.length ? '#' + parts.join('&') : '';
}

function render(results, profile, api) {
  const el = api.document.getElementById('results');
  while (el.firstChild) el.removeChild(el.firstChild);
  const print = api.document.getElementById('print-area');
  while (print.firstChild) print.removeChild(print.firstChild);

  const title = api.document.createElement('h2');
  title.textContent = results.length + ' programme' + (results.length === 1 ? '' : 's') + ' match your profile';
  el.appendChild(title);
  print.appendChild(title.cloneNode(true));

  if (!results.length) {
    const empty = api.document.createElement('p');
    empty.className = 'no-results';
    empty.textContent = 'No programme on the research page matches this profile yet. The guide notes almost every GCC programme requires a locally registered entity — check the GrantScout feed for the next call.';
    el.appendChild(empty);
    return;
  }
  for (const prog of results) {
    const card = api.document.createElement('article');
    card.className = 'result-card';
    const h = api.document.createElement('h3');
    h.textContent = prog.name;
    const meta = api.document.createElement('p');
    meta.className = 'meta';
    meta.textContent = prog.country + ' · ' + prog.type + ' · ' + prog.amount;
    const quote = api.document.createElement('blockquote');
    quote.textContent = '"' + prog.quote + '"';
    const hit = api.document.createElement('p');
    hit.className = 'match-reason';
    hit.textContent = prog.hits.length
      ? 'Strong fit for your focus: ' + prog.hits.join(', ')
      : 'Country and stage fit (no focus keyword match yet).';
    card.appendChild(h); card.appendChild(meta); card.appendChild(quote); card.appendChild(hit);
    if (/^https:\/\//.test(prog.url)) {
      const a = api.document.createElement('a');
      a.href = prog.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'Official page →';
      card.appendChild(a);
    }
    el.appendChild(card);
    const row = api.document.createElement('p');
    row.textContent = prog.name + ' — ' + prog.country + ' — ' + prog.type;
    print.appendChild(row);
  }
}

function init(api) {
  const doc = api.document;
  const win = api.window;
  const countrySel = doc.getElementById('country');
  const stageSel = doc.getElementById('stage');
  const focusInp = doc.getElementById('focus');
  const linkSpan = doc.getElementById('shareurl');
  const linkBtn = doc.getElementById('copylink');

  function readControls() {
    return { country: countrySel.value, stage: stageSel.value, focus: focusInp.value };
  }

  function apply(profile) {
    countrySel.value = profile.country || '';
    stageSel.value = profile.stage || '';
    focusInp.value = profile.focus || '';
    render(matchProgrammes(profile), profile, api);
    const hash = writeHash(profile);
    linkSpan.textContent = win.location.href.split('#')[0] + (hash || '');
    win.location.hash = hash;
  }

  function onHashChange() {
    apply(parseHash(win.location.hash));
  }

  doc.getElementById('matchbtn').addEventListener('click', () => apply(readControls()));
  linkBtn.addEventListener('click', () => {
    if (win.navigator && win.navigator.clipboard) {
      win.navigator.clipboard.writeText(linkSpan.textContent).catch(() => {});
    }
  });
  doc.getElementById('printbtn').addEventListener('click', () => win.print());
  win.addEventListener('hashchange', onHashChange);
  apply(parseHash(win.location.hash));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { COUNTRIES, STAGES, PROGRAMMES, matchProgrammes, parseHash, writeHash, normalise, render };
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  init({ document, window });
}
