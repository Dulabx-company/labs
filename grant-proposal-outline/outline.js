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
    const hashCall = hashParams().call || '';
    if ((url.searchParams.get('call') || '') === (id || '') && hashCall === (id || '') &&
        !(id || '') && !hashParams().text) return;
    if (id) url.searchParams.set('call', id); else url.searchParams.delete('call');
    window.history.replaceState(null, '', url.toString());
  } catch (_) { /* leave the address bar unchanged; the picker still applies */ }
}

// --- URL hash state ---------------------------------------------------------
// The current pick, filters and pasted text live in the URL hash as
// #call=<id>&region=<r>&q=<f>&text=<call text>, so one link carries the
// whole outline setup (the same hash shape as the sibling EU Partner
// Finder / shortlists). The hash is never sent to a server. The legacy
// ?call=/?region=/?q= query params still read (hash wins per field) and
// keep syncing live, so every published link keeps working.
//
// Pasted text rides along only in the hash and only under a clear cap:
// trimmed, control chars stripped, 4000 chars. Malformed encodings are
// ignored safely — a crafted hash can only ever set a bounded textarea,
// never markup or an unrelated call. A hashchange re-applies the shared
// state (pasted link, back/forward): #call names a call the picker
// offers and runs through selectCall, so a hostile id can never inject
// its own text; #text only applies when the hash carries no #call (a
// picked call's own filled text is never overridden by a stale hash body).
const HASH_TEXT_MAX = 4000;

function currentHash() {
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.hash === 'string') {
      return window.location.hash;
    }
  } catch (_) { /* fall through */ }
  return '';
}

// Hash params (without the leading '#'), or null when the hash carries
// none of this tool's keys — callers then leave state untouched.
function hashState(hash) {
  const s = typeof hash === 'string' ? hash.replace(/^#/, '') :
    currentHash().replace(/^#/, '');
  if (!s) return null;
  if (typeof URLSearchParams === 'undefined') return null;
  let p;
  try {
    p = new URLSearchParams(s);
  } catch (_) {
    return null;
  }
  if (!p.has('call') && !p.has('region') && !p.has('q') && !p.has('text')) return null;
  return {
    call: p.get('call') || '',
    region: p.get('region') || '',
    q: p.get('q') || '',
    text: p.get('text') || '',
  };
}

function hashParams() {
  return hashState() || { call: '', region: '', q: '', text: '' };
}

function cleanHashText(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, HASH_TEXT_MAX);
}

// Only ids the hash can honestly carry: the picker's grant ids. Any
// other token drops rather than travelling in a shared hash.
function cleanHashCall(id) {
  const s = String(id == null ? '' : id).trim();
  return /^[A-Za-z0-9._-]+$/.test(s) ? s : '';
}

function encodeHashState(state) {
  const st = state || {};
  let q;
  try {
    q = new URLSearchParams();
  } catch (_) {
    return '';
  }
  const call = cleanHashCall(st.call);
  if (call) q.set('call', call);
  if (st.region) q.set('region', String(st.region));
  if (st.q) q.set('q', String(st.q));
  const text = cleanHashText(st.text);
  if (text) q.set('text', text);
  const body = q.toString();
  return body ? '#' + body : '';
}

// The live link: picker value, region, funder text and (trimmed, capped)
// pasted text. The textarea's current content rides along, so a pasted
// custom call shares too; a picked call's filled text is the same body
// the outline is generated from.
function currentHashState() {
  const callEl = typeof document !== 'undefined' && document.getElementById ? $('call') : null;
  const regionEl = typeof document !== 'undefined' && document.getElementById ? $('region') : null;
  const qEl = typeof document !== 'undefined' && document.getElementById ? $('funderq') : null;
  const calEl = typeof document !== 'undefined' && document.getElementById ? $('caltext') : null;
  return {
    call: callEl ? String(callEl.value || '') : '',
    region: regionEl ? String(regionEl.value || '') : '',
    q: qEl ? String(qEl.value || '').trim() : '',
    text: calEl ? String(calEl.value || '') : '',
  };
}

function setHashState(state) {
  const hash = encodeHashState(state);
  try {
    if (typeof window !== 'undefined' && window.history && window.history.replaceState &&
        typeof window.location !== 'undefined') {
      const loc = window.location;
      const path = typeof loc.pathname === 'string' && loc.pathname
        ? loc.pathname
        : (() => {
            try {
              return new URL(loc.href).pathname;
            } catch (_) {
              return '/labs/grant-proposal-outline/';
            }
          })();
      const url = path + (loc.search || '') + hash;
      window.history.replaceState(window.history.state || null, '', url);
      return true;
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.location) window.location.hash = hash;
  } catch (_) { /* fall through */ }
  return false;
}

// Keep the hash carrying the current setup live, so copying the address
// bar at any moment shares exactly what is on screen. While a URL region
// is still pending application, syncFilterParams() owns the address bar
// (see there) and the DOM region is '' only because its option does not
// exist yet — the hash keeps the pending region in that case.
function syncHashState() {
  const st = currentHashState();
  if (typeof pendingRegion !== 'undefined' && pendingRegion && !st.region) st.region = pendingRegion;
  if (typeof pendingHashCall !== 'undefined' && pendingHashCall && !st.call) st.call = pendingHashCall;
  return setHashState(st);
}

function shareUrlFor(state) {
  const hash = encodeHashState(state || currentHashState());
  let here = '';
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.href === 'string' && window.location.href) {
      here = window.location.href.split('#', 1)[0];
    }
  } catch (_) { /* fall through */ }
  return (here || 'https://dulabx-company.github.io/labs/grant-proposal-outline/') + hash;
}

// Copy the share link: clipboard API first, a hidden textarea +
// execCommand('copy') fallback, then a prompt showing the link — the
// reader is never left without a way to share. Returns a promise
// resolving to {ok, url}.
function copyShareLink() {
  const status = $('shareNote');
  const url = shareUrlFor();
  syncHashState();
  function done(method) {
    if (status) status.textContent = 'Share link copied (' + method + ').';
    return { ok: true, url: url };
  }
  function fallback() {
    let ok = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      if (document.body && document.body.appendChild) document.body.appendChild(ta);
      if (ta.select) ta.select();
      try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (_) { ok = false; }
      if (ta.remove) ta.remove();
      else if (document.body && document.body.removeChild) document.body.removeChild(ta);
    } catch (_) { ok = false; }
    if (ok) return done('clipboard');
    if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
      window.prompt('Copy your share link:', url);
    }
    if (status) status.textContent = 'Copy the share link from the prompt.';
    return { ok: false, url: url };
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url).then(function () { return done('clipboard'); }, fallback);
    }
  } catch (_) { /* fall through to the textarea fallback */ }
  return Promise.resolve(fallback());
}

// Apply shared hash state. Returns false when the hash carries none of
// this tool's keys (plain anchor / no hash) so the page keeps its current
// state. A #call runs through selectCall (validated against the picker);
// #text applies only with no #call. Filters ride through pendingRegion
// and applyFilters, so a region the current list cannot yet offer stays
// alive until the live list settles.
function applyHashState(hash) {
  const st = hashState(hash);
  if (!st) return false;
  if (st.q && funderInput) funderInput.value = st.q;
  if (st.region) pendingRegion = st.region;
  const id = cleanHashCall(st.call);
  if (id) pendingHashCall = id;
  const picked = id ? selectCall(id) : null;
  if (!picked && st.text) {
    const el = caltextEl || $('caltext');
    if (el) el.value = cleanHashText(st.text);
  }
  applyFilters();
  syncHashState();
  return true;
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
// replaces them below when it loads. The initial pass is deferred to the
// init block at the bottom of the file: it must run AFTER the load-time
// hash application, because applyFilters re-broadcasts the setup into the
// URL — run before the hash lands, it would sync an empty DOM state and
// clobber the shared hash before anyone reads it. (The sections above
// only read DOM handles captured at the top; nothing here may touch the
// address bar.)
let CALLS = normalizeItems(window.PROP_OUTLINE_CALLS) || [];
// Capture the DOM element handles before any read/write (applyFilters and
// the load-time hash application run at module level below, in this order).
const callSel = $('call');
const regionSel = $('region');
const funderInput = $('funderq');
const caltextEl = $('caltext');

// Shareable filter links: ?region=<region>&q=<funder-or-name text>, synced
// with ?call= both ways (see syncCallParam). Restoring needs care: a real
// <select> rejects a value that is not one of its options yet, so a region
// read from the URL is held in pendingRegion and applied by the first
// applyFilters pass, once the region options exist. The funder text input
// has no such constraint and is set directly. A stale region that no
// offered call has is dropped by applyFilters and removed from the URL.
function readInitialFilters() {
  // Hash wins per field over the legacy query params, so a link written
  // by either shape restores the same picker (see the hash-state block).
  const fromHash = hashState();
  try {
    const search = (typeof window !== 'undefined' && window.location &&
      typeof window.location.search === 'string') ? window.location.search : '';
    const p = new URLSearchParams(search);
    return {
      region: (fromHash && fromHash.region) || p.get('region') || '',
      q: (fromHash && fromHash.q) || p.get('q') || '',
    };
  } catch (_) {
    return {
      region: fromHash ? fromHash.region : '',
      q: fromHash ? fromHash.q : '',
    };
  }
}
const initialFilters = readInitialFilters();
let pendingRegion = initialFilters.region;
// A #call= id the bundled list cannot satisfy yet (it names a call only
// the live feed offers) stays pending the same way, so the hash keeps
// carrying it — and loadLive applies it once the live list lands —
// instead of the first bundled pass silently dropping the shared pick.
let pendingHashCall = cleanHashCall((hashState() || {}).call);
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
  const regionList = Array.from(new Set(CALLS.map((c) => c.region)));
  // A hash-carried region may name a call list not loaded yet; never let
  // a rebuild with the wrong list silently drop the pending region.
  const hasRegionPending = pendingRegion && !regionList.includes(pendingRegion) && !liveSettled;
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
  if (hasRegionPending) {
    // keep pendingRegion for the live pass; picker stays unfiltered this pass
  } else {
    pendingRegion = '';
  }
  // A pending hash pick the settled list cannot offer is dropped for good,
  // so a stale #call= never rides in the address bar forever.
  if (liveSettled && pendingHashCall && !CALLS.some((x) => x.id === pendingHashCall)) {
    pendingHashCall = '';
  }
  const countEl = $('callcount');
  if (countEl) {
    countEl.textContent = (region || q)
      ? matchCount + ' of ' + CALLS.length + ' calls match the current filters'
      : CALLS.length + ' calls available — pick one or paste your own call text';
  }
  syncFilterParams();
  syncHashState();
}

function fillCalls(items) {
  CALLS = items;
  applyFilters();
}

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
    if (!id) { pendingHashCall = ''; syncCallParam(''); }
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
  syncHashState();
  return c;
}

callSel.addEventListener('change', () => selectCall(callSel.value));
regionSel.addEventListener('change', applyFilters);
funderInput.addEventListener('input', applyFilters);
$('caltext').addEventListener('input', syncHashState);
$('copy-link').addEventListener('click', () => { copyShareLink(); });
$('print-summary').addEventListener('click', printSummary);

function has(text, keys) {
  return keys.find((k) => text.includes(k));
}

// Plain-text snapshot of the current outline work, used by the printable
// one-page summary: the picked call (if any) and its official link, the
// outline sections, the evidence checklist and the criteria mapping —
// exactly the blocks on screen, reduced to text so the sheet reads
// cleanly on paper. Everything renders via textContent; the official
// link appears only when it passes safeLink.
function printSummaryText() {
  const lines = ['Grant proposal outline', ''];
  const call = CALLS.find((x) => x.id === (callSel.value || ''));
  if (call) {
    lines.push('Working from the public call: ' + call.title + ' \u2014 ' + call.funder +
      ', deadline ' + call.deadline + '.');
    const href = safeLink(call.url);
    if (href) lines.push('Official call page: ' + href);
    lines.push('');
  }
  lines.push('Outline (' + OUTLINE.length + ' sections)', '');
  OUTLINE.forEach(([name, wc], i) => {
    lines.push((i + 1) + '. ' + name + ' (' + wc + ' words)');
  });
  lines.push('', 'Required evidence & attachments', '');
  for (const a of ALWAYS_EVIDENCE) lines.push('- [ ] ' + a + ' (always)');
  const text = ($('caltext').value || '').toLowerCase();
  for (const [keys, item] of EVIDENCE) {
    const hit = has(text, keys);
    if (hit) lines.push('- [ ] ' + item + ' (matched by \u201C' + hit + '\u201D)');
  }
  lines.push('', 'Evaluation criteria mapping', '');
  let any = false;
  for (const [keys, [name, where]] of CRITERIA) {
    const hit = has(text, keys);
    if (!hit) continue;
    any = true;
    lines.push('- ' + name + ' \u2192 ' + where + ' (matched by \u201C' + hit + '\u201D)');
  }
  if (!any) {
    lines.push('No explicit scoring criteria detected in the call text — open the official call and map its published criteria here.');
  }
  return lines.join('\n');
}

function renderPrintSummary() {
  const area = $('printArea');
  if (!area) return;
  area.textContent = '';
  const generated = !($('results').hidden);
  const h = document.createElement('h2');
  h.textContent = 'Grant proposal outline';
  area.appendChild(h);
  const picked = CALLS.find((x) => x.id === (callSel.value || ''));
  const meta = document.createElement('p');
  meta.className = 'stats';
  meta.textContent = picked
    ? 'Working from the public call: ' + picked.title + ' \u2014 ' + picked.funder +
      ', deadline ' + picked.deadline + '.'
    : 'Pasted call text (no public call picked).';
  area.appendChild(meta);
  if (!generated) {
    const empty = document.createElement('p');
    empty.textContent = 'Nothing generated yet — pick a public call or paste your own call text, ' +
      'then press Generate outline. This one-page summary fills in here once an outline exists.';
    area.appendChild(empty);
    const btn = $('print-summary');
    if (btn) btn.disabled = true;
    return;
  }
  const btn = $('print-summary');
  if (btn) btn.disabled = false;
  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Section', 'Suggested words', 'What it should answer'].forEach((label) => {
    const th = document.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  OUTLINE.forEach(([name, wc, guide]) => {
    const tr = document.createElement('tr');
    [name, wc, guide].forEach((txt) => {
      const td = document.createElement('td');
      td.textContent = String(txt);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  area.appendChild(table);

  const evHead = document.createElement('h3');
  evHead.textContent = 'Required evidence & attachments';
  area.appendChild(evHead);
  const evList = document.createElement('ul');
  for (const a of ALWAYS_EVIDENCE) {
    const li = document.createElement('li');
    li.textContent = a + ' (always)';
    evList.appendChild(li);
  }
  const text = ($('caltext').value || '').toLowerCase();
  for (const [keys, item] of EVIDENCE) {
    const hit = has(text, keys);
    if (!hit) continue;
    const li = document.createElement('li');
    li.textContent = item + ' (matched by \u201C' + hit + '\u201D)';
    evList.appendChild(li);
  }
  area.appendChild(evList);

  const critHead = document.createElement('h3');
  critHead.textContent = 'Evaluation criteria mapping';
  area.appendChild(critHead);
  const critList = document.createElement('ul');
  let anyCrit = false;
  for (const [keys, [name, where]] of CRITERIA) {
    const hit = has(text, keys);
    if (!hit) continue;
    anyCrit = true;
    const li = document.createElement('li');
    li.textContent = name + ' \u2192 ' + where + ' (matched by \u201C' + hit + '\u201D)';
    critList.appendChild(li);
  }
  if (!anyCrit) {
    const li = document.createElement('li');
    li.textContent = 'No explicit scoring criteria detected in the call text — open the official call and map its published criteria here.';
    critList.appendChild(li);
  }
  area.appendChild(critList);

  const href = picked ? safeLink(picked.url) : '';
  if (href) {
    const src = document.createElement('p');
    src.className = 'stats';
    src.textContent = 'Official call page: ' + href;
    area.appendChild(src);
  }
  const foot = document.createElement('p');
  foot.className = 'stats';
  foot.textContent = 'Generated at dulabx-company.github.io/labs/grant-proposal-outline/. ' +
    'Confirm every requirement on the official funder page before you apply.';
  area.appendChild(foot);
}

// Regenerate the sheet from the current screen, then print. With nothing
// generated yet this refuses honestly with the reason on screen — never
// a silent blank printout.
function printSummary() {
  renderPrintSummary();
  const status = $('shareNote');
  if ($('results').hidden) {
    if (status) status.textContent = 'Generate an outline first — nothing to print yet.';
    return { ok: false };
  }
  if (status) status.textContent = 'Opening the print view for your one-page outline summary.';
  if (typeof window !== 'undefined' && window.print) window.print();
  return { ok: true };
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
  renderPrintSummary();
  syncHashState();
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
      const deepLinkId = pendingDeepLink || pendingHashCall || previousId;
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
      const fallbackPick = pendingDeepLink || pendingHashCall;
      if (fallbackPick && CALLS.some((x) => x.id === fallbackPick)) selectCall(fallbackPick);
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
// A pasted/changed hash while this page is already open re-applies the
// shared setup, so following a shared link into an open page lands on
// the same outline — the sibling shortlists' shape. A hash without this
// tool's keys leaves the current work untouched.
try {
  if (typeof window !== 'undefined' && window && window.addEventListener) {
    window.addEventListener('hashchange', () => {
      if (applyHashState(currentHash())) {
        if (pendingDeepLink && CALLS.some((x) => x.id === pendingDeepLink)) selectCall(pendingDeepLink);
      }
    });
  }
} catch (_) { /* no event target: load-time handling below still applies */ }
const initiallyShared = hashState();
const applied = pendingDeepLink ? applyCallDeepLink(currentSearch()) : null;
if (applied && !pendingDeepLink) pendingDeepLink = '';
if (initiallyShared && !applied) applyHashState(currentHash());
else fillCalls(CALLS);
renderPrintSummary();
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
  hashState,
  encodeHashState,
  cleanHashText,
  cleanHashCall,
  currentHashState,
  shareUrlFor,
  applyHashState,
  copyShareLink,
  printSummary,
  printSummaryText,
  renderPrintSummary,
};
