'use strict';
// Grant Proposal Outline generator.
// Takes a funder call (a public call from GrantScout, or pasted text) and
// produces: a sectioned outline with suggested word counts, a required-evidence
// checklist, and an evaluation-criteria mapping. No API, no build, no tracking.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched first,
// so the call picker never drifts from GrantScout (EU and GCC calls alike).
// The bundled calls.js array (window.PROP_OUTLINE_CALLS) is only a fallback,
// used if the fetch fails or returns nothing usable. Picking a call fills the
// textarea from that grant's own title, funder, region, deadline, sectors and
// summary. Grant text is rendered via textContent only — never innerHTML —
// and only absolute https:// URLs become links; anything else renders as text.

// 1) Outline template — a standard grant-proposal structure. Word counts are a
//    generic starting point, not a funder rule.
const OUTLINE = [
  ['Executive summary', '150–300', 'One-paragraph pitch: the problem, your solution, the ask, and the impact a funder should remember.'],
  ['Problem / need statement', '250–400', 'Define the problem with evidence and state who is affected.'],
  ['Proposed solution / project description', '500–800', 'What you will do, and what makes it innovative or different.'],
  ['Objectives & outcomes', '200–350', 'Specific, measurable objectives and the outcomes each delivers.'],
  ['Methodology / work plan', '400–700', 'How the work is done: approach, milestones and timeline.'],
  ['Impact & evaluation plan', '250–400', 'How you will measure impact: indicators, baselines and success criteria.'],
  ['Budget & cost narrative', '300–500', 'Costs mapped to activities; use the funder\u2019s budget template if one exists.'],
  ['Team & qualifications', '200–400', 'Relevant experience, track record and any partner organisations.'],
  ['Sustainability / viability', '150–300', 'How the work or impact continues beyond the award.'],
];

// 2) Evidence rules — keyword -> evidence item. Items matched by a keyword in the
//    call text are shown with the keyword; the ALWAYS items are always listed.
const EVIDENCE = [
  [['registration', 'incorporat', 'legal', 'tax'], 'Proof of registration / incorporation and tax status'],
  [['audited', 'audit', 'financial statement', 'financials', 'account'], 'Recent financial statements or audited accounts'],
  [['budget', 'cost', 'line item', 'spend'], 'Detailed budget / cost breakdown (often in the funder\u2019s template)'],
  [['match', 'co-fund', 'cofund', 'own contribution'], 'Evidence of matching or co-funding / own contribution'],
  [['cv', 'experience', 'track record', 'competenc', 'capability'], 'Team CVs and relevant track record'],
  [['letter', 'support', 'partn', 'mo u', 'commitment letter'], 'Letters of support / partnership or MOU documents'],
  [['sustain', 'long-term', 'long term', 'viab'], 'Sustainability or long-term viability plan'],
  [['governance', 'board', 'accountable', 'reporting'], 'Governance / board or reporting structure'],
  [['ethics', 'consent', 'human subject', 'data protection', 'gdpr'], 'Ethics approval, consent forms or data-protection plan'],
  [['compliance', 'regulat', 'permit', 'licence', 'license'], 'Relevant licences, permits or compliance statements'],
  [['work plan', 'milestone', 'timescale', 'gantt'], 'Work plan / milestone schedule'],
  [['impact', 'outcome', 'benefit'], 'Baseline data or prior results that evidence impact'],
];
const ALWAYS_EVIDENCE = [
  'Completed official application form',
  'Signed undertaking / declaration by the applicant',
  'Proof of eligibility (e.g. registration, sector, location) per the call',
];

// 3) Criteria rules — keyword -> (criterion, where to answer it).
const CRITERIA = [
  [['innovat', 'novel'], ['Novelty / innovation', 'Proposed solution']],
  [['impact', 'outcome', 'benefit'], ['Impact & outcomes', 'Objectives & impact plan']],
  [['feasib', 'work plan', 'method', 'approach', 'risk'], ['Feasibility', 'Methodology / work plan']],
  [['budget', 'value for money', 'cost', 'financial'], ['Financial feasibility / value for money', 'Budget & cost narrative']],
  [['sustain', 'viab'], ['Sustainability', 'Sustainability']],
  [['capac', 'competenc', 'track record', 'governance', 'experience'], ['Applicant capacity', 'Team & qualifications']],
  [['align', 'strategic', 'national', 'vision'], ['Strategic alignment', 'Problem / need & objectives']],
  [['scalab', 'replicat', 'diffusion', 'beyond'], ['Scalability', 'Impact & evaluation; sustainability']],
  [['partner', 'collaborat'], ['Partnerships / collaboration', 'Team & qualifications']],
  [['compliance', 'regulat'], ['Compliance / regulatory fit', 'Methodology; supporting evidence']],
];

const $ = (id) => document.getElementById(id);
const FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
const ROLLING = 'rolling';

// Shareable call deep link: ?call=<grant-id>, synced both ways. The param is
// validated on the way in — only ids the picker actually offers may be
// applied, so a shared or mistyped link can never fill the textarea from
// arbitrary text — and selectCall writes the picked id back (or deletes the
// param for the blank "paste my own" option), so the address bar always
// holds a copyable link for the current pick. Other params are preserved.
function syncCallParam(id) {
  if (typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if ((url.searchParams.get('call') || '') === (id || '')) return;
    if (id) url.searchParams.set('call', id); else url.searchParams.delete('call');
    window.history.replaceState(null, '', url.toString());
  } catch (_) { /* leave the address bar unchanged; the picker still applies */ }
}

function applyCallDeepLink(search) {
  let id = '';
  try {
    id = new URLSearchParams(search == null ? '' : search).get('call') || '';
  } catch (_) {
    id = '';
  }
  if (!id) return null;
  const c = CALLS.find((x) => x.id === id);
  if (!c) return null;
  return selectCall(c.id);
}

// Keep only entries carrying the fields the picker and caption render, drop
// past-dated entries, and normalize the rest. EU and GCC calls alike are
// offered: the outline works for any funder in the feed. A deadline is
// 'rolling' or an ISO date; anything else is dropped rather than invented.
// Returns null when the payload is not a grant list at all.
function normalizeItems(raw) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  const today = new Date().toISOString().slice(0, 10);
  const out = [];
  for (const g of list) {
    if (!g || typeof g !== 'object') continue;
    const deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (deadline !== ROLLING && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) continue;
    if (deadline !== ROLLING && deadline < today) continue;
    if (!g.title || !g.funder || !g.region || !g.id) continue;
    const sectors = Array.isArray(g.sectors)
      ? g.sectors.map((s) => String(s)).filter(Boolean)
      : [];
    out.push({
      id: String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      sectors,
      deadline,
      url: g.url == null ? '' : String(g.url),
      summary: g.summary == null ? '' : String(g.summary),
    });
  }
  return out;
}

// Only absolute https:// URLs may become links. The value is assigned via
// the href property (never innerHTML) and whitespace, quotes or angle
// brackets are rejected outright. URLs with embedded credentials
// (https://user:pass@host/...) are rejected too: the host a reader sees
// is not the host the link opens. Returns '' when the value is not one.
function safeLink(v) {
  const s = String(v == null ? '' : v).trim();
  if (s.slice(0, 8) !== 'https://') return '';
  if (/[\s\u0000-\u0020\u007f<>\"]/.test(s)) return '';
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return '';
  return s;
}

// populate the call picker from the bundled calls first; the live feed
// replaces them below when it loads.
let CALLS = normalizeItems(window.PROP_OUTLINE_CALLS) || [];
const callSel = $('call');
const regionSel = $('region');
const funderInput = $('funderq');

// Shareable filter links: ?region=<region>&q=<funder-or-name text>, synced
// with ?call= both ways (see syncCallParam). Restoring needs care: a real
// <select> rejects a value that is not one of its options yet, so a region
// read from the URL is held in pendingRegion and applied by the first
// applyFilters pass, once the region options exist. The funder text input
// has no such constraint and is set directly. A stale region that no
// offered call has is dropped by applyFilters and removed from the URL.
function readInitialFilters() {
  try {
    const search = (typeof window !== 'undefined' && window.location &&
      typeof window.location.search === 'string') ? window.location.search : '';
    const p = new URLSearchParams(search);
    return { region: p.get('region') || '', q: p.get('q') || '' };
  } catch (_) {
    return { region: '', q: '' };
  }
}
const initialFilters = readInitialFilters();
let pendingRegion = initialFilters.region;
let liveSettled = false; // true once the live pass (or its failure) is final
if (initialFilters.q && funderInput) funderInput.value = initialFilters.q;

function syncFilterParams() {
  if (typeof window === 'undefined' || !window.history || !window.history.replaceState ||
      !window.location || typeof window.location.href !== 'string') return;
  // While a URL region is still pending application (the bundled pass runs
  // before the live feed replaces the call list), do not touch the address
  // bar: the DOM region is '' only because the option does not exist yet.
  if (pendingRegion && !(regionSel && regionSel.value)) return;
  try {
    const url = new URL(window.location.href);
    const region = (regionSel && regionSel.value) || '';
    const q = funderInput ? String(funderInput.value || '').trim() : '';
    if ((url.searchParams.get('region') || '') === region &&
        (url.searchParams.get('q') || '') === q) return;
    if (region) url.searchParams.set('region', region); else url.searchParams.delete('region');
    if (q) url.searchParams.set('q', q); else url.searchParams.delete('q');
    window.history.replaceState(null, '', url.toString());
  } catch (_) { /* leave the address bar unchanged; the filters still apply */ }
}

// Narrow the picker with the region and funder/call-name filters. The
// currently selected call is pinned into the rebuilt options even when the
// filters exclude it, so a deliberate pick (and the text it filled in) is
// never silently dropped. Links and captions still go through safeLink and
// textContent only — nothing here renders markup from grant data.
function applyFilters() {
  const region = ((regionSel && regionSel.value) || '') || pendingRegion || '';
  const q = funderInput ? String(funderInput.value || '').trim().toLowerCase() : '';
  const keep = (c) =>
    (!region || c.region === region) &&
    (!q || c.funder.toLowerCase().includes(q) || c.title.toLowerCase().includes(q));
  const current = CALLS.find((x) => x.id === (callSel.value || ''));
  // Capture the wanted id BEFORE any rebuild: clearing the select via
  // textContent resets its value to '' in a real browser, so reading
  // callSel.value after the rebuild would always see '' and drop the pin.
  const wantedId = current ? current.id : (callSel.value || '');
  const shown = CALLS.filter(keep);
  const matchCount = shown.length;
  if (current && !shown.some((x) => x.id === current.id)) shown.push(current);
  const regions = Array.from(new Set(CALLS.map((c) => c.region))).sort((a, b) => a.localeCompare(b));
  regionSel.textContent = '';
  const allOpt = document.createElement('option');
  allOpt.value = '';
  allOpt.textContent = 'All regions';
  regionSel.appendChild(allOpt);
  for (const r of regions) {
    const o = document.createElement('option');
    o.value = r;
    o.textContent = r;
    regionSel.appendChild(o);
  }
  regionSel.value = regions.includes(region) ? region : '';
  callSel.textContent = '';
  const blank = document.createElement('option');
  blank.value = '';
  blank.textContent = 'Paste my own call text';
  callSel.appendChild(blank);
  for (const c of shown) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.funder + ' — ' + c.title + ' (' + c.region + ', ' + c.deadline + ')';
    callSel.appendChild(o);
  }
  callSel.value = shown.some((x) => x.id === wantedId) ? wantedId : '';
  // Keep a pending URL region alive only while the current call list cannot
  // satisfy it AND a live list may still replace this one (loadLive's final
  // pass clears it for good). Bundled pass with a region the fallback copy
  // lacks must not lose the link before the live feed arrives.
  if (pendingRegion && !regions.includes(pendingRegion) && !liveSettled) {
    // keep pendingRegion for the live pass; picker stays unfiltered this pass
  } else {
    pendingRegion = '';
  }
  const countEl = $('callcount');
  if (countEl) {
    countEl.textContent = (region || q)
      ? matchCount + ' of ' + CALLS.length + ' calls match the current filters'
      : CALLS.length + ' calls available — pick one or paste your own call text';
  }
  syncFilterParams();
}

function fillCalls(items) {
  CALLS = items;
  applyFilters();
}
fillCalls(CALLS);

function callText(c) {
  return [c.title, c.funder, c.region, 'Deadline: ' + c.deadline, (c.sectors || []).join(', '), c.summary || ''].join('\n');
}

function selectCall(id) {
  const c = CALLS.find((x) => x.id === id);
  const cap = $('caption');
  if (!c) {
    cap.hidden = true;
    if (callSel) callSel.value = '';
    // Only clear the URL when the user explicitly picks the blank option;
    // a stale/invalid id must not wipe a param it (or load) just applied.
    if (!id) syncCallParam('');
    return null;
  }
  if (callSel) callSel.value = c.id;
  syncCallParam(c.id);
  $('caltext').value = callText(c);
  cap.textContent = '';           // clears children and text; never write DOM read-only accessors
  const intro = document.createElement('span');
  intro.textContent = 'Working from the public call: ' + c.title + ' — ' + c.funder +
    ', deadline ' + c.deadline + '. ';
  const href = safeLink(c.url);
  if (href) {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Official call page';
    cap.append(intro, a);
  } else {
    const note = document.createElement('span');
    note.textContent = 'No usable official call page link in the feed.';
    cap.appendChild(intro);
    cap.appendChild(note);
  }
  cap.hidden = false;
  return c;
}

callSel.addEventListener('change', () => selectCall(callSel.value));
regionSel.addEventListener('change', applyFilters);
funderInput.addEventListener('input', applyFilters);

function has(text, keys) {
  return keys.find((k) => text.includes(k));
}

function generate() {
  const text = ($('caltext').value || '').toLowerCase();
  // outline is always the full template
  const ol = $('outline');
  ol.textContent = '';
  for (const [name, wc, guide] of OUTLINE) {
    const div = document.createElement('div');
    div.className = 'sec';
    const h = document.createElement('h3');
    h.textContent = name;
    const wcspan = document.createElement('span');
    wcspan.className = 'wc';
    wcspan.textContent = ' ' + wc + ' words';
    h.appendChild(wcspan);
    const p = document.createElement('p');
    p.textContent = guide;
    div.appendChild(h);
    div.appendChild(p);
    ol.appendChild(div);
  }
  // evidence: always-required + keyword-matched
  const ev = $('evidence');
  ev.textContent = '';
  const addLi = (txt, why, isAlways) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = txt;
    if (isAlways) {
      const badge = document.createElement('span');
      badge.className = 'always';
      badge.textContent = ' always';
      li.appendChild(badge);
      li.appendChild(span);
    } else {
      li.appendChild(span);
      const whyEl = document.createElement('div');
      whyEl.className = 'why';
      whyEl.textContent = why ? 'matched by \u201C' + why + '\u201D' : '';
      li.appendChild(whyEl);
    }
    ev.appendChild(li);
  };
  for (const a of ALWAYS_EVIDENCE) addLi(a, null, true);
  for (const [keys, item] of EVIDENCE) {
    const hit = has(text, keys);
    if (hit) addLi(item, hit, false);
  }
  // criteria mapping
  const crit = $('criteria');
  crit.textContent = '';
  let critCount = 0;
  for (const [keys, [name, where]] of CRITERIA) {
    const hit = has(text, keys);
    if (!hit) continue;
    critCount++;
    const tr = document.createElement('tr');
    const c1 = document.createElement('td'); c1.textContent = name;
    const c2 = document.createElement('td'); c2.textContent = where;
    const c3 = document.createElement('td'); c3.textContent = '\u201C' + hit + '\u201D';
    tr.append(c1, c2, c3);
    crit.appendChild(tr);
  }
  $('critnote').hidden = critCount > 0;
  $('results').hidden = false;
  $('copy').hidden = false;
  $('md').hidden = false;
  $('print').hidden = false;
}

$('print').addEventListener('click', () => window.print());

// Markdown export. The selected public call (if any) becomes a header block
// so a file handed to a co-author or reviewer shows which call it works
// from. The title and funder stay plain text (the feed is untrusted) and
// only a link that passes safeLink is written — the same rule as the
// on-screen caption.
function outlineMarkdown() {
  const lines = ['# Grant proposal outline', ''];
  const call = CALLS.find((x) => x.id === (callSel.value || ''));
  if (call) {
    lines.push('Working from the public call: ' + call.title + ' \u2014 ' + call.funder +
      ', deadline ' + call.deadline + '.');
    const href = safeLink(call.url);
    if (href) lines.push('Official call page: ' + href);
    lines.push('');
  }
  for (const [name, wc, guide] of OUTLINE) {
    lines.push('## ' + name + ' (' + wc + ' words)', guide, '');
  }
  lines.push('## Required evidence & attachments', '');
  for (const a of ALWAYS_EVIDENCE) lines.push('- [ ] ' + a + ' (always)');
  const text = ($('caltext').value || '').toLowerCase();
  for (const [keys, item] of EVIDENCE) {
    const hit = has(text, keys);
    if (hit) lines.push('- [ ] ' + item + ' (matched by \u201C' + hit + '\u201D)');
  }
  lines.push('## Evaluation criteria mapping', '');
  for (const [keys, [name, where]] of CRITERIA) {
    const hit = has(text, keys);
    if (hit) lines.push('- ' + name + ' \u2192 ' + where + ' (matched by \u201C' + hit + '\u201D)');
  }
  return lines.join('\n');
}

$('generate').addEventListener('click', generate);
$('copy').addEventListener('click', () => {
  navigator.clipboard.writeText(outlineMarkdown())
    .then(() => { $('copy').textContent = 'Copied \u2713'; setTimeout(() => { $('copy').textContent = 'Copy outline as Markdown'; }, 1500); })
    .catch(() => { window.prompt('Copy the outline below:', outlineMarkdown()); });
});

// Download the generated outline as a .md file. Blob + object URL + a
// programmatic <a download> click is the only serverless way to write a
// real file. The filename slugs the selected call's id (feed ids are
// untrusted, never path material); no selected call gets the generic name.
// Where a browser lacks the primitives it falls back to a prompt showing
// the text, the same escape hatch the copy button uses.
function mdFilename(call) {
  if (call) {
    const slug = String(call.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (slug) return 'proposal-outline-' + slug + '.md';
  }
  return 'grant-proposal-outline.md';
}

function downloadMarkdown() {
  const md = outlineMarkdown();
  const call = CALLS.find((x) => x.id === (callSel.value || ''));
  const fname = mdFilename(call);
  try {
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => { URL.revokeObjectURL(url); }, 2000);
    const btn = $('md');
    const label = String(btn.textContent);
    btn.textContent = 'Saved \u2713';
    setTimeout(() => { btn.textContent = label; }, 1500);
  } catch (_) {
    if (window.prompt) window.prompt('Save the outline as ' + fname + ':', md);
  }
}

$('md').addEventListener('click', downloadMarkdown);

// Fetch the live GrantScout feed. Any failure (network, HTTP, unusable
// shape, or no calls left after filtering) keeps the bundled copy.
let pendingDeepLink = '';
function currentSearch() {
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.search === 'string') {
      return window.location.search;
    }
  } catch (_) { /* fall through */ }
  return '';
}
function loadLive() {
  if (typeof fetch !== 'function') { liveSettled = true; return Promise.resolve(CALLS); }
  return fetch(FEED_URL)
    .then((res) => {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then((raw) => {
      const items = normalizeItems(raw);
      if (!items || items.length === 0) throw new Error('grant feed returned no usable calls');
      liveSettled = true;
      const previousId = CALLS.find((x) => x.id === (callSel.value || '')) ? callSel.value : '';
      fillCalls(items);
      const status = $('status');
      if (status) status.textContent = 'Showing live GrantScout calls (' + CALLS.length + ').';
      const deepLinkId = pendingDeepLink || previousId;
      if (deepLinkId && CALLS.some((x) => x.id === deepLinkId)) selectCall(deepLinkId);
      return CALLS;
    })
    .catch((err) => {
      liveSettled = true;
      applyFilters();
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled calls:', err && err.message);
      }
      const status = $('status');
      if (status) status.textContent = 'Live GrantScout feed unavailable — showing the bundled copy (' + CALLS.length + ' calls).';
      if (pendingDeepLink && CALLS.some((x) => x.id === pendingDeepLink)) selectCall(pendingDeepLink);
      return CALLS;
    });
}
pendingDeepLink = (() => {
  try {
    return new URLSearchParams(currentSearch()).get('call') || '';
  } catch (_) {
    return '';
  }
})();
const applied = pendingDeepLink ? applyCallDeepLink(currentSearch()) : null;
if (applied && !pendingDeepLink) pendingDeepLink = '';
const livePromise = loadLive();

// Exposed for the regression tests (tests.match.js).
window.ProposalOutline = {
  FEED_URL,
  normalizeItems,
  safeLink,
  callText,
  selectCall,
  applyCallDeepLink,
  getCalls: () => CALLS,
  ready: livePromise,
  outlineMarkdown,
  mdFilename,
  downloadMarkdown,
};
