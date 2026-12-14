// Regression guards for the caption builder in outline.js: no innerHTML sink,
// every value rendered as text, only absolute https links become hrefs, and
// the live GrantScout feed replaces the bundled calls (past-dated dropped).
// Run: node --test grant-proposal-outline/tests.match.js
// Also boots with a ?call= deep link to verify shareable picker links.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(__dirname + '/outline.js', 'utf8');

// DOM stub: only the elements outline.js touches. textContent is an accessor
// because, as in the real DOM, setting it removes the child nodes.
function el() {
  const e = {
    value: '', _text: '', hidden: false, target: '', rel: '', href: '',
    children: [],
    appendChild(c) { this.children.push(c); },
    removeChild(c) { const i = this.children.indexOf(c); if (i !== -1) this.children.splice(i, 1); },
    append(...cs) { cs.forEach((c) => this.children.push(c)); },
    click() { this.clicked = true; },
    handlers: {},
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    dispatchEvent(ev) { (this.handlers[ev.type] || []).forEach((fn) => fn(ev)); },
  };
  Object.defineProperty(e, 'textContent', {
    get() { return e._text; },
    set(v) { e._text = String(v); e.children.length = 0; },
  });
  return e;
}
const els = {};
const document = {
  getElementById: (id) => els[id] || (els[id] = el()),
  createElement: () => el(),
};

const calls = [{
  id: 'evil-1',
  title: 'Evil <img src=x onerror=alert(1)> Grant',
  funder: 'F&nder <script>alert(2)</script>',
  region: 'UAE',
  sectors: ['health'],
  deadline: '2027-01-01',
  url: "javascript:alert('x')",
  summary: 'A summary',
}, {
  id: 'good-1',
  title: 'Good Grant',
  funder: 'Good Funder',
  region: 'UAE',
  sectors: ['health'],
  deadline: '2027-02-01',
  url: 'https://example.org/call',
  summary: 'A summary',
}];

const ctx = vm.createContext({ window: { PROP_OUTLINE_CALLS: calls }, document, navigator: {}, console });
vm.runInContext(code, ctx);

test('outline.js never assigns an innerHTML sink', () => {
  assert.ok(!/\.innerHTML\s*=/.test(code), 'innerHTML assignment found in outline.js');
});

// A stub whose `children` mirror is a read-only accessor, like the real DOM:
// writing to it must throw a TypeError in strict mode.
function makeReadOnlyChildrenStub() {
  const stub = el();
  const arr = [];
  Object.defineProperty(stub, 'children', {
    get() { return arr; },
    set() { throw new TypeError('Cannot set property children of #<Element> which has only a getter'); },
  });
  stub.append = (...cs) => cs.forEach((c) => arr.push(c));
  return { stub, read: () => arr };
}

test('change handler never writes a read-only DOM accessor (children)', () => {
  const { stub, read } = makeReadOnlyChildrenStub();
  Object.defineProperty(stub, 'children', { get() { return read(); } });
  els.captionBackup = stub;
  // Run the handler against the read-only stub instead of the real caption.
  const origGet = document.getElementById;
  document.getElementById = (id) => (id === 'caption' ? stub : origGet(id));
  try {
    els.call.value = 'evil-1';
    assert.doesNotThrow(() => els.call.dispatchEvent({ type: 'change' }),
      'change handler threw — it wrote a read-only DOM property');
    assert.equal(stub.hidden, false, 'caption still shown after the change');
  } finally {
    document.getElementById = origGet;
    delete els.captionBackup;
  }
});

test('caption renders hostile values as text, not markup', () => {
  els.call.value = 'evil-1';
  els.call.dispatchEvent({ type: 'change' });
  const cap = els.caption;
  assert.equal(cap.hidden, false);
  const text = cap.children.map((c) => c.textContent).join('');
  assert.ok(text.includes('Evil <img src=x onerror=alert(1)> Grant'), 'title present as text');
  assert.ok(text.includes('F&nder <script>alert(2)</script>'), 'funder present as text');
  assert.ok(text.includes('No usable official call page link'), 'plain-text note instead of a dead link');
  // No element keeps a raw hostile href; javascript: URLs never reach an href.
  const all = [cap, ...cap.children];
  assert.ok(!all.some((e) => String(e.href).indexOf('javascript:') === 0), 'no javascript: href');
  const link = cap.children.find((c) => c.textContent === 'Official call page');
  assert.equal(link, undefined, 'no dead anchor for a rejected url');
  assert.ok(text.includes('No usable official call page link'), 'plain-text note instead of a dead link');
});

test('caption keeps a good http(s) link', () => {
  els.call.value = 'good-1';
  els.call.dispatchEvent({ type: 'change' });
  const link = els.caption.children.find((c) => c.textContent === 'Official call page');
  assert.equal(link.href, 'https://example.org/call');
  assert.equal(link.rel, 'noopener');
  assert.equal(link.target, '_blank');
});

test('a missing call hides the caption', () => {
  els.call.value = 'no-such-call';
  els.call.dispatchEvent({ type: 'change' });
  assert.equal(els.caption.hidden, true);
});

// --- live-feed path: bundled copy first, live GrantScout feed replaces it ---
// The main context above has no fetch, so it stays on the bundled copy. Boot
// a second context with a stubbed fetch to exercise the live path offline:
const test2 = require('node:test');

function bootWithFetch(fetchImpl, bundled, search) {
  const els2 = {};
  const doc2 = {
    getElementById: (id) => els2[id] || (els2[id] = el()),
    createElement: () => el(),
  };
  const win = { PROP_OUTLINE_CALLS: bundled, console };
  if (search != null) {
    win.location = { href: 'https://dulabx-company.github.io/labs/grant-proposal-outline/' + search, search };
  }
  const sandbox = { window: win, document: doc2, navigator: {}, console, Date, URL, URLSearchParams };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const ctx2 = vm.createContext(sandbox);
  vm.runInContext(code, ctx2);
  return { win, els: els2 };
}

function liveResponse(items) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(items) });
}

const LIVE = [
  { id: 'live-eu-1', title: 'Live EU grant', funder: 'European Commission', region: 'EU', sectors: ['research'], deadline: '2099-01-15', url: 'https://ec.europa.eu/live-1', summary: 'EU research call' },
  { id: 'live-gcc-1', title: 'GCC-wide innovation grant', funder: 'Gulf Funder', region: 'GCC', sectors: ['innovation'], deadline: '2099-03-01', url: 'https://example.org/gcc', summary: 'Open to every GCC country.' },
  { id: 'live-past-1', title: 'Closed Saudi grant', funder: 'Old Funder', region: 'Saudi Arabia', sectors: ['fintech'], deadline: '2000-01-01', url: 'https://example.org/old', summary: 'Already closed.' },
  { id: 'live-evil-1', title: 'Evil grant', funder: 'Evil Funder', region: 'Qatar', sectors: ['fintech'], deadline: '2099-04-01', url: 'javascript:alert(1)', summary: 'Must not become a link.' },
];

test2('live GrantScout feed replaces the bundled calls and drops past-dated entries', async () => {
  const { win, els: elsL } = bootWithFetch(liveResponse(LIVE), calls);
  await win.ProposalOutline.ready;
  const got = win.ProposalOutline.getCalls();
  assert.deepEqual(got.map((c) => c.id), ['live-eu-1', 'live-gcc-1', 'live-evil-1']);
  // the picker was rebuilt from the live list, with the blank option first
  const selChildren = elsL.call.children;
  assert.equal(selChildren[0].value, '');
  assert.ok(selChildren.some((o) => o.value === 'live-eu-1'), 'EU call offered');
  // picking the evil live call still never creates a javascript: href
  elsL.call.value = 'live-evil-1';
  elsL.call.dispatchEvent({ type: 'change' });
  const link = elsL.caption.children.find((c) => c.textContent === 'Official call page');
  assert.equal(link, undefined, 'no dead anchor for the evil live call');
});

test2('feed failure keeps the bundled calls on screen', async () => {
  const { win, els: elsF } = bootWithFetch('reject', calls);
  const got = await win.ProposalOutline.ready;
  assert.deepEqual(got.map((c) => c.id), ['evil-1', 'good-1']);
  assert.ok(elsF.call.children.some((o) => o.value === 'good-1'), 'bundled call still offered');
  assert.ok(String(elsF.status.textContent).includes('unavailable'), 'status explains the fallback');
});

test2('normalizeItems and safeLink guard the feed shape and links', () => {
  const api = ctx.window.ProposalOutline;
  assert.equal(api.normalizeItems({ nope: true }), null);
  assert.equal(api.safeLink('https://example.org/x'), 'https://example.org/x');
  assert.equal(api.safeLink('http://example.org/x'), '');
  assert.equal(api.safeLink('javascript:alert(1)'), '');
  assert.equal(api.safeLink('//example.org/x'), '');
  assert.equal(api.safeLink('https://example.org/a b'), '');
  assert.equal(api.safeLink('https://***@evil.example/x'), '');
  assert.equal(api.safeLink('https://user:pass@evil.example/x'), '');
  assert.equal(api.safeLink('https://'), '');
  assert.equal(api.safeLink('https:///path'), '');
  assert.equal(api.safeLink('   '), '');
  assert.equal(api.safeLink(''), '');
});

test2('?call= deep link selects a bundled call on load and rejects unknown ids', async () => {
  const { win, els: elsD } = bootWithFetch('reject', calls, '?call=good-1');
  await win.ProposalOutline.ready;
  assert.equal(elsD.call.value, 'good-1');
  assert.equal(elsD.caption.hidden, false);
  assert.ok(String(elsD.caltext.value).includes('Good Grant'));

  const bad = bootWithFetch('reject', calls, '?call=no-such-call');
  await bad.win.ProposalOutline.ready;
  const badCaltext = bad.els.caltext ? bad.els.caltext.value : '';
  assert.ok(!badCaltext || !String(badCaltext).includes('Good Grant'));
  assert.equal(bad.els.caption ? bad.els.caption.hidden : true, true);
});

test2('?call= deep link survives the live GrantScout feed replacing the picker', async () => {
  const { win, els: elsLD } = bootWithFetch(liveResponse(LIVE), calls, '?call=live-gcc-1');
  await win.ProposalOutline.ready;
  assert.equal(elsLD.call.value, 'live-gcc-1');
  assert.ok(String(elsLD.caltext.value).includes('GCC-wide innovation grant'));
});

// --- ?call= picker -> URL sync ---------------------------------------------
// History stub for the contexts booted below: replaceState rewrites
// win.location.href/search, like a real browser address bar.
function bootWithHistory(fetchImpl, bundled, search, extraWin) {
  const win = { PROP_OUTLINE_CALLS: bundled, console };
  // copyShareLink reads the page navigator; share ONE object between the
  // sandbox global and win.navigator so a test can install a clipboard
  // through extraWin before boot (explained below where it is wired).
  win.navigator = {};
  // Window event target: the page registers hashchange on window; the
  // stub must capture it or the listener never exists.
  win.window = win;
  win.__handlers = {};
  win.addEventListener = (type, fn) => { (win.__handlers[type] = win.__handlers[type] || []).push(fn); };
  win.dispatchEvent = (ev) => { (win.__handlers[ev.type] || []).forEach((fn) => fn(ev)); };
  const callsLog = [];
  win.history = {
    replaceState(_state, _title, url) {
      callsLog.push(String(url));
      // Resolve like a browser: a relative path keeps the page origin.
      const abs = new URL(String(url), 'https://dulabx-company.github.io/');
      win.location.href = abs.toString();
      win.location.pathname = abs.pathname;
      win.location.search = abs.search;
      win.location.hash = abs.hash;
    },
  };
  // Split the boot string at '#': a real location.search never holds a
  // hash fragment, and one leaked into search poisons the legacy reads.
  const raw = search || '';
  const hashAt = raw.indexOf('#');
  const searchPart = hashAt === -1 ? raw : raw.slice(0, hashAt);
  win.location = {
    href: 'https://dulabx-company.github.io/labs/grant-proposal-outline/' + raw,
    pathname: '/labs/grant-proposal-outline/',
    search: searchPart,
    hash: hashAt === -1 ? '' : raw.slice(hashAt),
  };
  win.__replaceStateLog = callsLog;
  if (extraWin) Object.assign(win, extraWin(win));
  const els2 = {};
  // The markup ships #results hidden until generate() reveals it; the
  // stub must start it that way or the print empty-state never triggers.
  els2.results = el(); els2.results.hidden = true;
  const doc2 = {
    getElementById: (id) => els2[id] || (els2[id] = el()),
    createElement: () => el(),
    body: el(),
    execCommand: () => false,
  };
  const sandbox = { window: win, document: doc2, navigator: {}, console, Date, URL, URLSearchParams };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  // copyShareLink reads the page navigator: share the resolved object so
  // tests can install a clipboard on win.navigator before boot.
  sandbox.navigator = win.navigator;
  vm.runInContext(code, vm.createContext(sandbox));
  return { win, els: els2, callsLog };
}

test2('picking a call in the dropdown writes ?call= to the URL; blank pick clears it, other params kept', async () => {
  const { win, els: elsS, callsLog } = bootWithHistory('reject', calls, '?utm=share');
  await win.ProposalOutline.ready;
  assert.equal(new URL(win.location.href).searchParams.get('utm'), 'share');
  elsS.call.value = 'good-1';
  elsS.call.dispatchEvent({ type: 'change' });
  const afterPick = new URL(win.location.href);
  assert.equal(afterPick.searchParams.get('call'), 'good-1', 'picked call is shareable from the address bar');
  assert.equal(afterPick.searchParams.get('utm'), 'share', 'unrelated params preserved');
  assert.ok(callsLog.length >= 1, 'replaceState used (no reload)');
  elsS.call.value = '';
  elsS.call.dispatchEvent({ type: 'change' });
  const afterBlank = new URL(win.location.href);
  assert.equal(afterBlank.searchParams.get('call'), null, 'blank paste-my-own pick removes ?call=');
  assert.equal(afterBlank.searchParams.get('utm'), 'share', 'unrelated params still preserved');
});

test2('invalid picked id never writes ?call= or wipes an applied deep link', async () => {
  const { win, els: elsI, callsLog } = bootWithHistory('reject', calls, '?call=good-1&utm=x');
  await win.ProposalOutline.ready;
  // Deep-link application found ?call= already correct, so no rewrite needed.
  assert.equal(new URL(win.location.href).searchParams.get('call'), 'good-1');
  const before = callsLog.length;
  elsI.call.value = 'no-such-call';
  elsI.call.dispatchEvent({ type: 'change' });
  assert.equal(new URL(win.location.href).searchParams.get('call'), 'good-1',
    'invalid id does not clear the applied ?call=');
  assert.equal(callsLog.length, before, 'no replaceState for an invalid id');
});

test2('picking a live-feed call after the feed replaces the picker writes ?call=', async () => {
  const { win, els: elsLP } = bootWithHistory(liveResponse(LIVE), calls, '');
  await win.ProposalOutline.ready;
  elsLP.call.value = 'live-gcc-1';
  elsLP.call.dispatchEvent({ type: 'change' });
  assert.equal(new URL(win.location.href).searchParams.get('call'), 'live-gcc-1');
});

// --- region/funder filters -------------------------------------------------
// The stubs are plain objects: setting .value never auto-validates against
// the option children, and 'change'/'input' dispatch exactly like the real
// controls. applyFilters rebuilds both selects from text via textContent.
test2('region and funder filters narrow the picker and rebuild the region list', async () => {
  const { win, els: elsRF } = bootWithFetch(liveResponse(LIVE), calls);
  await win.ProposalOutline.ready;
  const regions = elsRF.region.children.map((o) => o.value);
  assert.deepEqual(regions.filter(Boolean), ['EU', 'GCC', 'Qatar'], 'region options come from the offered calls');
  elsRF.region.value = 'Qatar';
  elsRF.region.dispatchEvent({ type: 'change' });
  const callsAfter = elsRF.call.children.map((o) => o.value).filter(Boolean);
  assert.deepEqual(callsAfter, ['live-evil-1'], 'only Qatar calls are offered');
  elsRF.region.value = '';
  elsRF.region.dispatchEvent({ type: 'change' });
  elsRF.funderq.value = 'EUROPEAN';
  elsRF.funderq.dispatchEvent({ type: 'input' });
  assert.deepEqual(elsRF.call.children.map((o) => o.value).filter(Boolean), ['live-eu-1'], 'funder filter is case-insensitive');
  elsRF.funderq.value = 'innovation grant';
  elsRF.funderq.dispatchEvent({ type: 'input' });
  assert.deepEqual(elsRF.call.children.map((o) => o.value).filter(Boolean), ['live-gcc-1'], 'title filter matches too');
  elsRF.funderq.value = '';
  elsRF.funderq.dispatchEvent({ type: 'input' });
  assert.equal(elsRF.call.children.map((o) => o.value).filter(Boolean).length, 3, 'clearing the filters restores every call');
});

test2('a selected call survives a filter that excludes it, and stays pickable', async () => {
  const { win, els: elsPK } = bootWithFetch(liveResponse(LIVE), calls);
  await win.ProposalOutline.ready;
  elsPK.call.value = 'live-eu-1';
  elsPK.call.dispatchEvent({ type: 'change' });
  assert.ok(String(elsPK.caltext.value).includes('Live EU grant'));
  elsPK.region.value = 'Qatar';
  elsPK.region.dispatchEvent({ type: 'change' });
  assert.ok(elsPK.call.children.some((o) => o.value === 'live-eu-1'), 'selected call is pinned in the picker');
  assert.equal(elsPK.call.value, 'live-eu-1', 'the selection itself survives the filter rebuild');
  elsPK.call.value = 'live-evil-1';
  elsPK.call.dispatchEvent({ type: 'change' });
  assert.ok(String(elsPK.caltext.value).includes('Evil grant'), 'the new pick fills the text again');
  assert.equal(elsPK.caption.children.find((c) => c.textContent === 'Official call page'), undefined,
    'the filter path never turns a javascript: url into a link');
});

// A browser-faithful <select> stub: setting textContent='' removes the
// options AND resets value to '' (selectedIndex -1), and setting .value
// to a non-option yields ''. The plain el() stub above keeps value, which
// masked the labs66 bug where applyFilters re-read callSel.value after
// the clear and silently lost the selection.
function selEl() {
  const e = {
    _text: '', hidden: false, children: [],
    appendChild(c) { this.children.push(c); },
    append(...cs) { cs.forEach((c) => this.children.push(c)); },
    handlers: {},
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    dispatchEvent(ev) { (this.handlers[ev.type] || []).forEach((fn) => fn(ev)); },
  };
  let val = '';
  Object.defineProperty(e, 'value', {
    get() { return val; },
    set(v) { val = e.children.some((c) => c.value === String(v)) ? String(v) : ''; },
  });
  Object.defineProperty(e, 'textContent', {
    get() { return e._text; },
    set(v) { e._text = String(v); e.children.length = 0; if (v === '') val = ''; },
  });
  return e;
}

function bootSelectFaithful(fetchImpl, bundled) {
  const els2 = {};
  const doc2 = {
    getElementById: (id) => els2[id] || (els2[id] = id === 'call' || id === 'region' ? selEl() : el()),
    createElement: () => el(),
  };
  const win = { PROP_OUTLINE_CALLS: bundled, console };
  const sandbox = { window: win, document: doc2, navigator: {}, console, Date, URL, URLSearchParams };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  vm.runInContext(code, vm.createContext(sandbox));
  return { win, els: els2 };
}

test2('browser-faithful select: pinned selection survives a filter rebuild', async () => {
  const { win, els: elsB } = bootSelectFaithful(liveResponse(LIVE), calls);
  await win.ProposalOutline.ready;
  elsB.call.value = 'live-eu-1';
  elsB.call.dispatchEvent({ type: 'change' });
  assert.ok(String(elsB.caltext.value).includes('Live EU grant'));
  elsB.region.value = 'Qatar';
  elsB.region.dispatchEvent({ type: 'change' });
  assert.ok(elsB.call.children.some((o) => o.value === 'live-eu-1'), 'selected call pinned in options');
  assert.equal(elsB.call.value, 'live-eu-1', 'selection restored after the textContent clear');
  assert.equal(elsB.region.value, 'Qatar', 'region filter selection itself preserved');
});

test2('callText carries the official fields of a real live call', () => {
  const api = ctx.window.ProposalOutline;
  const got = api.normalizeItems(LIVE);
  const eu = got.find((c) => c.id === 'live-eu-1');
  const text = api.callText(eu);
  for (const frag of ['Live EU grant', 'European Commission', 'EU', 'Deadline: 2099-01-15', 'research', 'EU research call']) {
    assert.ok(text.includes(frag), 'call text carries ' + JSON.stringify(frag));
  }
});

// --- shareable filter links (?region= / ?q=) and the match-count line -------
test2('?region= and ?q= links restore the picker filters on load', async () => {
  const byRegion = bootWithFetch(liveResponse(LIVE), calls, '?region=Qatar');
  await byRegion.win.ProposalOutline.ready;
  assert.equal(byRegion.els.region.value, 'Qatar', 'region filter restored from the link');
  assert.deepEqual(byRegion.els.call.children.map((o) => o.value).filter(Boolean),
    ['live-evil-1'], 'picker narrowed to the linked region');
  assert.ok(String(byRegion.els.callcount.textContent).includes('1 of 3'),
    'match count reflects the restored filter');

  const byName = bootWithFetch(liveResponse(LIVE), calls, '?q=european');
  await byName.win.ProposalOutline.ready;
  assert.equal(byName.els.funderq.value, 'european', 'funder text restored from the link');
  assert.deepEqual(byName.els.call.children.map((o) => o.value).filter(Boolean),
    ['live-eu-1'], 'picker narrowed to the linked funder text');
});

test2('changing the region or funder filters writes ?region=/?q=, clearing removes them', async () => {
  const { win, els: elsFS } = bootWithHistory('reject', calls, '?call=good-1&utm=share');
  await win.ProposalOutline.ready;
  elsFS.region.value = 'UAE';
  elsFS.region.dispatchEvent({ type: 'change' });
  let url = new URL(win.location.href);
  assert.equal(url.searchParams.get('region'), 'UAE', 'region filter is shareable from the address bar');
  assert.equal(url.searchParams.get('call'), 'good-1', 'picked-call param preserved');
  assert.equal(url.searchParams.get('utm'), 'share', 'unrelated params preserved');
  elsFS.funderq.value = 'good funder';
  elsFS.funderq.dispatchEvent({ type: 'input' });
  url = new URL(win.location.href);
  assert.equal(url.searchParams.get('q'), 'good funder', 'funder text filter is shareable too');
  assert.ok(String(elsFS.callcount.textContent).includes('1 of 2'), 'match count updates with the filters');
  elsFS.region.value = '';
  elsFS.region.dispatchEvent({ type: 'change' });
  elsFS.funderq.value = '';
  elsFS.funderq.dispatchEvent({ type: 'input' });
  url = new URL(win.location.href);
  assert.equal(url.searchParams.get('region'), null, 'clearing the region removes ?region=');
  assert.equal(url.searchParams.get('q'), null, 'clearing the funder text removes ?q=');
  assert.equal(url.searchParams.get('call'), 'good-1', '?call= survives filter clearing');
  assert.ok(String(elsFS.callcount.textContent).includes('2 calls available'),
    'match count returns to the full list');
});

test2('a stale ?region= that no offered call has is dropped and removed from the URL', async () => {
  const { win, els: elsST } = bootWithHistory(liveResponse(LIVE), calls, '?region=Nowhere&utm=x');
  await win.ProposalOutline.ready;
  assert.equal(elsST.region.value, '', 'unknown region falls back to all regions');
  assert.equal(new URL(win.location.href).searchParams.get('region'), null,
    'stale ?region= cleaned out of the address bar');
  assert.equal(new URL(win.location.href).searchParams.get('utm'), 'x', 'unrelated params still preserved');
});

test2('browser-faithful select: ?region= restore survives the option rebuild', async () => {
  const els2 = {};
  const doc2 = {
    getElementById: (id) => els2[id] || (els2[id] = id === 'call' || id === 'region' ? selEl() : el()),
    createElement: () => el(),
  };
  const win = { PROP_OUTLINE_CALLS: calls, console };
  win.location = { href: 'https://dulabx-company.github.io/labs/grant-proposal-outline/?region=Qatar', search: '?region=Qatar' };
  const sandbox = { window: win, document: doc2, navigator: {}, console, Date, URL, URLSearchParams, fetch: liveResponse(LIVE) };
  vm.runInContext(code, vm.createContext(sandbox));
  await win.ProposalOutline.ready;
  assert.equal(els2.region.value, 'Qatar', 'linked region selected even though the select started empty');
  assert.deepEqual(els2.call.children.map((o) => o.value).filter(Boolean),
    ['live-evil-1'], 'picker narrowed to the linked region');
});

// --- Markdown / PDF export buttons ------------------------------------------
// #md downloads the generated outline as a .md file (Blob + object URL + a
// programmatic <a download> click, the only serverless way to write a file);
// #print saves it as a PDF through the browser print dialog. The download
// falls back to a prompt where the primitives are missing, and its filename
// slugs the selected call's id so untrusted feed values never reach a path.
function bootWithExport(bundled, withPrimitives) {
  const els2 = {};
  // Pre-create the elements the real markup starts in a given state: the
  // export buttons ship hidden (the stub cannot model the HTML hidden
  // attribute on its own) and caltext starts empty.
  els2.caltext = el();
  for (const id of ['md', 'print', 'copy']) { els2[id] = el(); els2[id].hidden = true; }
  const anchors = [];
  const doc2 = {
    getElementById: (id) => els2[id] || (els2[id] = el()),
    createElement: (tag) => {
      const e = el();
      e.tagName = String(tag);
      if (e.tagName === 'a') anchors.push(e);
      return e;
    },
  };
  doc2.body = el();
  const win = { PROP_OUTLINE_CALLS: bundled, console };
  const timers = [];
  const exp = {};
  const sandbox = {
    window: win, document: doc2, navigator: {}, console, Date, URLSearchParams,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
  };
  if (withPrimitives) {
    sandbox.Blob = class { constructor(parts, opts) { this.parts = parts; this.type = (opts || {}).type; } };
    sandbox.URL = {
      createObjectURL: (b) => { exp.blobs = exp.blobs || []; exp.blobs.push(b); return 'blob:export-test'; },
      revokeObjectURL: (u) => { (exp.revoked = exp.revoked || []).push(u); },
    };
  } else {
    sandbox.URL = URL; // the real URL: no createObjectURL, so the code must fall back
  }
  vm.runInContext(code, vm.createContext(sandbox));
  return { win, els: els2, body: doc2.body, anchors, timers, exp };
}

test2('export buttons are hidden until generate reveals them', async () => {
  const { win, els } = bootWithExport(calls, false);
  await win.ProposalOutline.ready;
  assert.equal(els.md.hidden, true, 'download button starts hidden');
  assert.equal(els.print.hidden, true, 'print button starts hidden');
  assert.equal(els.copy.hidden, true, 'copy button starts hidden');
  els.caltext.value = 'A call about budget and impact';
  els.generate.dispatchEvent({ type: 'click' });
  assert.equal(els.md.hidden, false, 'download button revealed by generate');
  assert.equal(els.print.hidden, false, 'print button revealed by generate');
});

test2('download saves a .md file named after the selected call, with its header', async () => {
  const { win, els, body, anchors, timers, exp } = bootWithExport(calls, true);
  await win.ProposalOutline.ready;
  els.call.value = 'good-1';
  els.call.dispatchEvent({ type: 'change' });
  els.md.textContent = 'Download outline as Markdown';
  els.md.dispatchEvent({ type: 'click' });
  // The call caption builds its own <a> too; the download anchor is the
  // one the code stamps with the download attribute.
  const a = anchors.find((e) => e.download);
  assert.ok(a, 'the download anchor exists');
  assert.equal(a.clicked, true, 'the anchor was clicked programmatically');
  assert.equal(a.download, 'proposal-outline-good-1.md', 'safe slugged filename from the call id');
  assert.equal(a.href, 'blob:export-test', 'href is the object URL');
  assert.equal(body.children.length, 0, 'the anchor was removed again after the click');
  const md = exp.blobs[0].parts[0];
  assert.ok(md.startsWith('# Grant proposal outline'), 'markdown starts with the heading');
  assert.ok(md.includes('Working from the public call: Good Grant \u2014 Good Funder, deadline 2027-02-01.'),
    'the header names the selected call');
  assert.ok(md.includes('Official call page: https://example.org/call'), 'header carries the official link');
  assert.ok(md.includes('## Executive summary'), 'outline sections present');
  assert.equal(els.md.textContent, 'Saved \u2713', 'button flashes confirmation');
  timers[0]();
  assert.deepEqual(exp.revoked, ['blob:export-test'], 'the object URL is revoked');
  timers[1]();
  assert.equal(els.md.textContent, 'Download outline as Markdown', 'label restored');
});

test2('download with no call selected uses the generic name and omits the call header', async () => {
  const { win, els, anchors, exp } = bootWithExport(calls, true);
  await win.ProposalOutline.ready;
  els.caltext.value = 'budget impact partnership';
  els.md.dispatchEvent({ type: 'click' });
  const a = anchors.find((e) => e.download);
  assert.equal(a.download, 'grant-proposal-outline.md', 'generic filename without a call');
  const md = exp.blobs[0].parts[0];
  assert.ok(!md.includes('Working from the public call'), 'no call header when none is selected');
  assert.ok(md.includes('- [ ] Completed official application form'), 'always-required evidence still listed');
});

test2('hostile feed ids never reach the download path', async () => {
  const evilCalls = [{
    id: 'Evil/../x y', title: 'Evil grant', funder: 'Evil Funder', region: 'UAE',
    sectors: [], deadline: '2027-05-01', url: 'https://example.org/evil', summary: '',
  }];
  const { win, els, anchors, exp } = bootWithExport(evilCalls, true);
  await win.ProposalOutline.ready;
  els.call.value = 'Evil/../x y';
  els.call.dispatchEvent({ type: 'change' });
  els.md.dispatchEvent({ type: 'click' });
  const a = anchors.find((e) => e.download);
  assert.equal(a.download, 'proposal-outline-evil-x-y.md', 'id is slugged, path material stripped');
  assert.ok(exp.blobs[0].parts[0].includes('Evil grant'), 'the title stays plain text');
});

test2('download falls back to a prompt where the download primitives are missing', async () => {
  const { win, els } = bootWithExport(calls, false);
  const prompts = [];
  win.prompt = (msg, text) => { prompts.push([msg, text]); return ''; };
  await win.ProposalOutline.ready;
  els.md.dispatchEvent({ type: 'click' });
  assert.equal(prompts.length, 1, 'prompt fallback used');
  assert.ok(prompts[0][0].includes('grant-proposal-outline.md'), 'prompt names the file');
  assert.ok(prompts[0][1].includes('# Grant proposal outline'), 'prompt shows the markdown text');
});

test2('print button saves the result as PDF through the print dialog', async () => {
  const { win, els } = bootWithExport(calls, false);
  const printed = [];
  win.print = () => { printed.push(1); };
  await win.ProposalOutline.ready;
  els.print.dispatchEvent({ type: 'click' });
  assert.equal(printed.length, 1, 'window.print() called');
});

// --- URL-hash share state (#call=&region=&q=&text=) -------------------------
// The whole setup — picked call, region, funder text and pasted call text —
// rides in the URL hash, so one link restores the same outline. The legacy
// ?call=/?region=/?q= params still read (hash wins per field) and keep
// syncing, so every previously published link keeps working. Pasted text
// rides only in the hash, trimmed and capped at 4000 chars, and a #call
// always runs through selectCall — the picker's own validation.
function bootWithHashState(fetchImpl, bundled, searchWithHash, extraWin) {
  return bootWithHistory(fetchImpl, bundled, searchWithHash, extraWin);
}

test2('hash state encodes call/region/q/text, trims and caps pasted text, and round-trips', async () => {
  const { win, els: elsH } = bootWithHashState('reject', calls, '');
  await win.ProposalOutline.ready;
  const api = win.ProposalOutline;
  // pasted text longer than the cap is trimmed to it on encode
  const long = 'x'.repeat(5000);
  const enc = api.encodeHashState({ call: 'good-1', region: 'UAE', q: 'good funder', text: '  ' + long + '  ' });
  const sp = new URLSearchParams(enc.slice(1));
  assert.equal(sp.get('call'), 'good-1');
  assert.equal(sp.get('region'), 'UAE');
  assert.equal(sp.get('q'), 'good funder');
  assert.equal(sp.get('text').length, 4000, 'pasted text is capped at 4000 chars');
  // an empty state hashes to nothing (plain link, no dangling '#')
  assert.equal(api.encodeHashState({}), '');
  assert.equal(api.encodeHashState({ text: '   ' }), '');
  // a malformed call id never travels in a hash
  assert.equal(api.encodeHashState({ call: 'evil/../x y' }), '');
  // hashState only recognises this tool's own keys
  assert.equal(api.hashState('#section-2'), null);
  assert.equal(api.hashState(''), null);
  const st = api.hashState('#call=good-1&region=UAE&q=good&text=hello%20world');
  assert.deepEqual(JSON.parse(JSON.stringify(st)), { call: 'good-1', region: 'UAE', q: 'good', text: 'hello world' });
});

test2('a #call= hash link selects the call on load (bundled and live feed alike)', async () => {
  const bundled = bootWithHashState('reject', calls, '#call=good-1');
  await bundled.win.ProposalOutline.ready;
  assert.equal(bundled.els.call.value, 'good-1', 'hash pick applied to the picker');
  assert.equal(bundled.els.caption.hidden, false, 'caption shown for the hash pick');
  assert.ok(String(bundled.els.caltext.value).includes('Good Grant'), 'hash pick fills the textarea');

  const live = bootWithHashState(liveResponse(LIVE), calls, '#call=live-gcc-1&region=GCC');
  await live.win.ProposalOutline.ready;
  assert.equal(live.els.call.value, 'live-gcc-1', 'hash pick survives the live feed replacing the picker');
  assert.ok(String(live.els.caltext.value).includes('GCC-wide innovation grant'));
});

test2('a hostile #call= id is rejected by selectCall and never fills the textarea or writes ?call=', async () => {
  const { win, els: elsX } = bootWithHashState('reject', calls, '#call=no-such-call&text=hostile%20body');
  await win.ProposalOutline.ready;
  assert.equal(elsX.call.value, '', 'unknown hash id selects nothing');
  // The #text body may still apply (no valid #call): it lands only in the
  // bounded textarea as a value, never as markup, and never via ?call=.
  assert.equal(String(elsX.caltext.value), 'hostile body');
  assert.equal(new URL(win.location.href).searchParams.get('call'), null, 'no ?call= param written');
  assert.equal(elsX.caption.hidden, true, 'no caption for an unknown id');

  // A well-formed but unknown #call never overrides a picked call's own text.
  const good = bootWithHashState('reject', calls, '#call=good-1&text=stale%20body');
  await good.win.ProposalOutline.ready;
  assert.equal(good.els.call.value, 'good-1');
  assert.ok(String(good.els.caltext.value).includes('Good Grant'), 'valid #call wins over the stale #text body');
});

test2('#text= pasted text applies only with no valid #call, and is cleaned and capped', async () => {
  const plain = bootWithHashState('reject', calls, '#text=My%20own%20call%20about%20budget');
  await plain.win.ProposalOutline.ready;
  assert.equal(String(plain.els.caltext.value), 'My own call about budget');
  assert.equal(plain.els.call.value, '', 'no picker selection for pasted text');

  const long = encodeURIComponent('y'.repeat(6000));
  const capped = bootWithHashState('reject', calls, '#text=' + long);
  await capped.win.ProposalOutline.ready;
  assert.equal(String(capped.els.caltext.value).length, 4000, 'an overlong #text is capped on apply');
});

test2('#region=/#q= hash filters restore the filters and win over stale query params', async () => {
  const byHash = bootWithHashState(liveResponse(LIVE), calls, '#region=Qatar&q=european');
  await byHash.win.ProposalOutline.ready;
  assert.equal(byHash.els.region.value, 'Qatar', 'hash region restored');
  assert.equal(byHash.els.funderq.value, 'european', 'hash funder text restored');

  // Hash wins per field over the legacy query params.
  const mixed = bootWithHashState(liveResponse(LIVE), calls, '?region=EU&q=stale-query#q=hash-wins');
  await mixed.win.ProposalOutline.ready;
  assert.equal(mixed.els.funderq.value, 'hash-wins', 'hash funder text beats ?q=');
  assert.equal(mixed.els.region.value, 'EU', 'query region still applies where the hash is silent');
});

test2('hashchange re-applies a pasted shared link; a foreign hash leaves the page untouched', async () => {
  const { win, els: elsC } = bootWithHistory('reject', calls, '');
  await win.ProposalOutline.ready;
  assert.equal(elsC.call.value, '');
  // Simulate following a shared link into the open page.
  win.location.hash = '#call=good-1&region=UAE';
  win.dispatchEvent({ type: 'hashchange' });
  assert.equal(elsC.call.value, 'good-1', 'hashchange selects the shared call');
  assert.ok(String(elsC.caltext.value).includes('Good Grant'), 'hashchange fills the textarea');
  // An unrelated in-page anchor must not clear the current work.
  win.location.hash = '#evidence-block';
  win.dispatchEvent({ type: 'hashchange' });
  assert.equal(elsC.call.value, 'good-1', 'foreign hash leaves the selection untouched');
  assert.ok(String(elsC.caltext.value).includes('Good Grant'), 'foreign hash leaves the text untouched');
});

test2('copy share link copies the live URL (hash first, textarea fallback) and survives clipboard absence', async () => {
  const copyCalls = [];
  const prompts = [];
  const { win, els: elsL } = bootWithHashState('reject', calls, '', (w) => {
    w.navigator = { clipboard: { writeText: (t) => { copyCalls.push(t); return Promise.resolve(); } } };
    return {};
  });
  await win.ProposalOutline.ready;
  elsL.call.value = 'good-1';
  elsL.call.dispatchEvent({ type: 'change' });
  elsL.caltext.value = 'My pasted call text';
  elsL['copy-link'].dispatchEvent({ type: 'click' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(copyCalls.length, 1, 'clipboard API used');
  const copied = new URL(copyCalls[0]);
  assert.equal(copied.hash ? new URLSearchParams(copied.hash.slice(1)).get('call') : '', 'good-1', 'copied link carries the pick in the hash');
  // After a successful pick the textarea holds the call's own filled text,
  // so the live hash carries it as the #text body the picker state produces
  // (asserted structurally: the parameter exists and round-trips).
  const copiedParams = new URLSearchParams(copied.hash.slice(1));
  assert.ok(copiedParams.has('text'), 'copied link carries the pasted/picked text in the hash');
  assert.ok(copiedParams.get('text').length > 0, 'copied #text body is non-empty');
  assert.equal(copied.searchParams.get('call'), 'good-1', 'legacy ?call= also present');
  assert.ok(String(elsL.shareNote.textContent).includes('copied'), 'confirmation note shown');

  // No clipboard API and a failing execCommand: the prompt fallback still
  // hands the reader their link instead of failing silently.
    const noClip = bootWithHashState('reject', calls, '', (w) => {
    w.navigator = {};
    w.prompt = (msg, text) => { prompts.push([msg, text]); return ''; };
    return {};
  });
  await noClip.win.ProposalOutline.ready;
  noClip.els.caltext.value = 'fallback body';
  const res = await noClip.win.ProposalOutline.copyShareLink();
  assert.ok(String(res.url).includes('#text=fallback+body'), 'fallback returns the share link');
  assert.equal(prompts.length, 1, 'prompt fallback used when clipboard is unavailable');
  assert.ok(prompts[0][1].includes('#text=fallback+body'), 'prompt shows the link');
});

test2('the share link the picker state produces restores the same setup in a fresh page', async () => {
  const first = bootWithHashState('reject', calls, '');
  await first.win.ProposalOutline.ready;
  first.els.call.value = 'good-1';
  first.els.call.dispatchEvent({ type: 'change' });
  first.els.region.value = 'UAE';
  first.els.region.dispatchEvent({ type: 'change' });
  const url = first.win.ProposalOutline.shareUrlFor();
  const hash = new URL(url).hash;

  const second = bootWithHashState('reject', calls, hash);
  await second.win.ProposalOutline.ready;
  assert.equal(second.els.call.value, 'good-1', 'fresh page restores the pick from the shared link');
  assert.equal(second.els.region.value, 'UAE', 'fresh page restores the region from the shared link');
  assert.ok(String(second.els.caltext.value).includes('Good Grant'), 'fresh page restores the filled text');
});

test2('printable one-page summary renders the outline, evidence and criteria as text, never markup', async () => {
  const { win, els: elsP } = bootWithHashState('reject', calls, '');
  await win.ProposalOutline.ready;
  const api = win.ProposalOutline;
  // Before any generate, the print area says so honestly and print-summary
  // refuses with the reason on screen instead of a silent blank sheet.
  api.renderPrintSummary();
  // textContent on the stub is flat (children own their text), so collect
  // recursively like a reader sees the rendered sheet.
  const collect = (e) => ((e && e._text) || '') + ' ' +
    ((e && e.children) || []).map(collect).join(' ');
  assert.ok(collect(elsP.printArea).includes('Nothing generated yet'),
    'empty-state explains nothing is generated yet');
  assert.equal(elsP['print-summary'] ? elsP['print-summary'].disabled : true, true, 'print-summary disabled before generate');
  const refused = api.printSummary();
  assert.equal(refused.ok, false, 'print-summary refuses before generate');

  elsP.call.value = 'evil-1';
  elsP.call.dispatchEvent({ type: 'change' });
  elsP.generate.dispatchEvent({ type: 'click' });
  api.renderPrintSummary();
  const areaText = collect(elsP.printArea);
  assert.ok(areaText.includes('Grant proposal outline'), 'print area titled');
  assert.ok(areaText.includes('Evil <img src=x onerror=alert(1)> Grant'), 'call title present as text');
  // The hostile title/funder appear only as textContent values; no created
  // element ever carries a javascript: href.
  const walk = (e) => [e, ...((e.children || []).flatMap(walk))];
  assert.ok(!walk(elsP.printArea).some((e) => String(e.href).indexOf('javascript:') === 0),
    'hostile feed url never becomes a print link');
  assert.ok(areaText.includes('Required evidence & attachments'), 'evidence block present');
  assert.ok(areaText.includes('Completed official application form'), 'always-required evidence present');
  assert.ok(areaText.includes('Evaluation criteria mapping'), 'criteria block present');
  assert.ok(areaText.includes('No explicit scoring criteria'), 'honest criteria-empty note present');

  // printSummaryText mirrors the same content as plain text.
  const txt = api.printSummaryText();
  assert.ok(txt.includes('Executive summary (150–300 words)'), 'text summary carries the sections');
  assert.ok(txt.includes('Required evidence & attachments'), 'text summary carries the evidence heading');
  assert.ok(txt.includes('- [ ] Completed official application form (always)'), 'text summary carries the checklist');

  // The dedicated print button prints (window.print) once generated.
  const printed = [];
  win.print = () => { printed.push(1); };
  const ok = api.printSummary();
  assert.equal(ok.ok, true, 'print-summary prints once generated');
  assert.equal(printed.length, 1, 'window.print() called via print-summary');
});