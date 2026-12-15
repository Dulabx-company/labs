'use strict';
// Regression tests for the grant-calendar (node --test grant-calendar/tests/).
// It loads the real bundled data files and calendar.js against a minimal DOM
// stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled copy when it loads
//     (past-dated and dateless entries dropped, "rolling" kept in the list
//     but excluded from the ICS);
//   - if the fetch fails, the bundled arrays stay on screen;
//   - only absolute https grant urls become links (javascript:/data:/
//     protocol-relative/scheme-less/quote-bearing urls render as text);
//   - ICS title/funder text is escaped (commas, semicolons, newlines).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const here = __dirname;

function makeElement(tag) {
  const el = {
    tagName: tag,
    value: '',
    textContent: '',
    hidden: false,
    className: '',
    href: '',
    rel: '',
    children: [],
    listeners: {},
    append(...kids) {
      this.children.push(...kids);
    },
    appendChild(k) {
      this.children.push(k);
      return k;
    },
    addEventListener(ev, fn) {
      (this.listeners[ev] = this.listeners[ev] || []).push(fn);
    },
    fire(ev) {
      (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this }));
    },
    click() {
      this.fire('click');
    },
    remove() {},
    setAttribute() {},
    style: {},
  };
  // Assigning textContent='' clears children, like a real DOM element.
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) {
      this._text = v;
      if (v === '') this.children.length = 0;
    },
  });
  return el;
}

function walk(el, fn) {
  fn(el);
  (el.children || []).forEach((c) => walk(c, fn));
}

// Boot calendar.js. fetchImpl: null = no fetch (bundled-only run),
// 'reject' = fetch fails, otherwise a (url) => Promise<response> stub.
// search: the window.location.search string for ?region= deep-link tests;
// hash: the URL hash for share-link tests; the defaults '' mean plain
// visits, as with a reader who opens the page without a link.
function boot(fetchImpl, search, hash) {
  const window = {};
  const dataFiles = ['grants.js', 'grants-gcc.js'];
  const dataCtx = vm.createContext({ window, console });
  dataFiles.forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(here, '..', f), 'utf8'), dataCtx, { filename: f });
  });

  const els = {};
  ['region', 'rows', 'count', 'empty', 'download', 'hint',
    'copy-link', 'share-note', 'print-summary', 'print-area'].forEach((id) => {
    els[id] = makeElement(id === 'region' ? 'select' : 'div');
  });

  let lastBlob = null;
  const URL = {
    createObjectURL: (blob) => {
      lastBlob = blob;
      return 'blob:mock';
    },
    revokeObjectURL: () => {},
  };
  const Blob = class {
    constructor(parts, opts) {
      this._parts = parts.join('');
      this.type = (opts && opts.type) || '';
    }
  };

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    body: makeElement('body'),
    execCommand: () => true,
  };

  // A minimal location with query + hash; the sandbox's top-level `location`
  // and window.location both point at it, and history.replaceState rewrites
  // the URL in place so the page code can be exercised like a browser.
  const locUrl = {
    pathname: '/labs/grant-calendar/',
    search: typeof search === 'string' ? search : '',
    hash: typeof hash === 'string' ? hash : '',
    get href() {
      return 'https://dulabx-company.github.io' + this.pathname + this.search + this.hash;
    },
  };
  const location = locUrl;
  const history = {
    state: null,
    calls: [],
    replaceState(state, _title, url) {
      this.calls.push(url);
      this.state = state;
      locUrl.search = '';
      locUrl.hash = '';
      if (typeof url === 'string' && url) {
        const h = url.indexOf('#');
        const q = url.indexOf('?');
        if (q !== -1) locUrl.search = url.slice(q, h !== -1 ? h : undefined) + '';
        if (h !== -1) locUrl.hash = url.slice(h);
        locUrl.search = locUrl.search.replace(/^#.*$/, '');
        locUrl.hash = locUrl.hash.replace(/^\?.*$/, '');
      }
    },
  };
  const navigator = {
    clipboard: {
      writeText(url) {
        navigator.clipboard.copied = url;
        return Promise.resolve();
      },
      copied: null,
    },
  };
  window.location = location;
  window.history = history;
  window.addEventListener = (ev, fn) => {
    (window.listeners = window.listeners || {});
    (window.listeners[ev] = window.listeners[ev] || []).push(fn);
  };
  window.print = () => { window.printCalls = (window.printCalls || 0) + 1; };

  const sandbox = {
    window,
    document,
    location,
    history,
    navigator,
    URL,
    Blob,
    console,
    Date,
  };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'calendar.js'), 'utf8'), appCtx, {
    filename: 'calendar.js',
  });

  return { window, els, lastBlobRef: () => lastBlob, api: window.GrantCalendar,
    location, history, navigator };
}

function liveResponse(items) {
  return () => Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(items),
  });
}

function downloadForRegion(booted, region) {
  const { els, lastBlobRef } = booted;
  els.region.value = region;
  els.region.fire('change');
  els.download.fire('click');
  const blob = lastBlobRef();
  return { blob, countText: els.count.textContent };
}

function unfold(ics) {
  // RFC 5545: a line starting with a single space continues the previous line.
  return ics.split('\r\n').reduce((lines, line) => {
    if (line.charAt(0) === ' ') {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
    return lines;
  }, []);
}

function renderTree(els) {
  const out = [];
  walk(els.rows, (el) => out.push(el));
  return out;
}

const LIVE = [
  { id: 'live-eu-1', title: 'Live EU, grant; one', funder: 'European Commission', region: 'EU', deadline: '2099-01-15', url: 'https://ec.europa.eu/live-1' },
  { id: 'live-gcc-1', title: 'Live GCC grant', funder: 'Gulf Funder', region: 'GCC', deadline: '2099-02-01', url: 'https://example.org/gcc' },
  { id: 'live-rolling-1', title: 'Rolling Saudi grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: 'rolling', url: 'https://example.org/rolling' },
  { id: 'live-past-1', title: 'Closed grant', funder: 'Old Funder', region: 'EU', deadline: '2000-01-01', url: 'https://example.org/old' },
  { id: 'live-evil-1', title: 'Evil grant', funder: 'Evil, Funder; Inc', region: 'EU', deadline: '2099-03-01', url: 'javascript:alert(1)' },
  { id: 'live-Nordics-1', title: 'Live Nordics grant', funder: 'Nordic Funder', region: 'Nordics', deadline: '2099-04-01', url: 'https://example.org/nordics' },
  { id: 'live-Denmark-1', title: 'Live Denmark grant', funder: 'Danish Funder', region: 'Denmark', deadline: '2099-05-01', url: 'https://example.org/dk' },
];

test('region select defaults to "All regions" (first option, empty value)', () => {
  const { els } = boot(null);
  const first = els.region.children[0];
  assert.strictEqual(first.value, '');
  assert.match(first.textContent, /^All regions \(\d+\)$/);
});

test('live feed replaces the bundled copy; past dropped, rolling kept, ICS dated-only', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Live data is on screen, not the bundled arrays.
  // (Compared as a joined string: the array comes from the vm realm, so
  // deepStrictEqual would reject it on prototype identity alone.)
  assert.strictEqual(
    api.getData().map((g) => g.id).sort().join(','),
    'live-Denmark-1,live-Nordics-1,live-eu-1,live-evil-1,live-gcc-1,live-rolling-1');
  assert.match(els.region.children[0].textContent, /^All regions \(6\)$/);
  assert.ok(els.region.children.some((c) => c.value === 'Gulf'),
    'the Gulf bucket (incl. the rolling-only Saudi Arabia rows) must appear in the select');

  // Count text reflects the live rows.
  els.region.value = '';
  els.region.fire('change');
  assert.match(els.count.textContent, /^6 open deadlines across all regions \(5 dated, 1 rolling \(list only\)\)$/);

  // GCC ICS carries exactly the one dated GCC grant; the rolling Saudi grant
  // has no date and must not become an event. (Both sit in the Gulf bucket
  // now that per-state rows are grouped.)
  const { blob, countText } = downloadForRegion(booted, 'Gulf');
  assert.match(countText, /in Gulf \(1 dated, 1 rolling \(list only\)\)$/);
  const lines = unfold(blob._parts);
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.ok(lines.some((l) => l === 'DTSTART;VALUE=DATE:20990201'));

  // EU ICS: two dated grants (evil included); the javascript: url never
  // becomes an ICS URL line, and title/funder punctuation is escaped.
  const eu = downloadForRegion(booted, 'EU');
  const euLines = unfold(eu.blob._parts);
  assert.strictEqual(euLines.filter((l) => l === 'BEGIN:VEVENT').length, 2);
  assert.ok(euLines.some((l) => l.startsWith('URL:https://ec.europa.eu/live-1')));
  assert.ok(!euLines.some((l) => l.startsWith('URL:javascript:')),
    'a javascript: url must not become an ICS URL line');
  assert.ok(euLines.some((l) => l.includes('Live EU\\, grant\\; one')),
    'commas/semicolons in titles must be ICS-escaped');
  assert.ok(euLines.some((l) => l.includes('Evil\\, Funder\\; Inc')),
    'commas/semicolons in funders must be ICS-escaped');
});

test('a javascript: grant url renders as plain text, never a link', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const nodes = renderTree(booted.els);
  const links = nodes.filter((el) => el.tagName === 'a');
  assert.ok(links.length >= 2, 'valid https grants still render as links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')),
    'no rendered link may leave https');
  assert.ok(!links.some((a) => a.textContent === 'Evil grant'),
    'the javascript: grant title must be plain text, not a link');
  const rowTexts = nodes.filter((el) => el.tagName === 'td').map((el) => el.textContent);
  assert.ok(rowTexts.includes('Evil grant'),
    'the javascript: grant title still shows as text');
});

test('safeHref allows only absolute https urls', () => {
  const { api } = boot(null);
  assert.strictEqual(api.safeHref('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.strictEqual(api.safeHref('  https://example.org/x  '), 'https://example.org/x');
  assert.strictEqual(api.safeHref('http://example.org/x'), null);
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('data:text/html;base64,x'), null);
  assert.strictEqual(api.safeHref('//evil.example/x'), null);
  assert.strictEqual(api.safeHref('evil.example/x'), null);
  assert.strictEqual(api.safeHref('/relative/path'), null);
  assert.strictEqual(api.safeHref('https://x.org/" onclick="alert(1)'), null);
  assert.strictEqual(api.safeHref('https://trusted.example@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref('https:///path'), null);
  assert.strictEqual(api.safeHref('   '), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('ICS escaping neutralises newlines and backslashes in grant text', () => {
  const { api } = boot(null);
  assert.strictEqual(api.icsEscape('a,b;c\\d\ne\r\nf'), 'a\\,b\\;c\\\\d\\ne\\nf');
  const ics = api.toICS([{
    id: 'x-1',
    title: 'Line one\nSUMMARY:injected',
    funder: 'Funder',
    region: 'EU',
    deadline: '2099-01-01',
    url: 'https://example.org/x',
  }]);
  const lines = unfold(ics);
  assert.ok(!lines.some((l) => l === 'SUMMARY:injected'),
    'a newline in a title must not forge an ICS line');
  assert.ok(lines.some((l) => l.startsWith('SUMMARY:Line one')),
    'the escaped title still appears as a SUMMARY');
});

test('fetch failure keeps the bundled GCC/EU copy on screen', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  const { els, window } = booted;
  const bundled = (window.DEADLINE_GRANTS || []).concat(window.GCC_DEADLINE_GRANTS || []);
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  // The bundled copy is a snapshot the live feed replaces; on screen it is
  // the normalized bundled data (deduped, past deadlines dropped).
  assert.match(els.count.textContent, new RegExp('^' + booted.api.getData().length + ' open deadlines'));
  assert.ok(els.hint.textContent.includes('bundled'),
    'the fallback should be signposted to the reader');
});

test('a GCC region is offered in the select and the ICS for it is well-formed', () => {
  const booted = boot(null);
  const { els, window } = booted;

  // The grouped Gulf bucket (every GCC-state row, including region "GCC"
  // itself) is offered in the region select.
  const gulfOption = els.region.children.find((c) => c.value === 'Gulf');
  assert.ok(gulfOption, 'Gulf should be an option in the region select');
  assert.match(gulfOption.textContent, /^Gulf \(\d+\)$/);

  // Expected event count = dated grants on screen (the normalized bundled
  // data: deduped by id, past deadlines dropped) in the Gulf bucket.
  const all = booted.api.getData();
  const expected = all.filter((g) => booted.api.isGulfRegion(g.region) && /^\d{4}-\d{2}-\d{2}$/.test(g.deadline)).length;
  assert.ok(expected > 0, 'there should be at least one Gulf grant with an open deadline');

  const { blob, countText } = downloadForRegion(booted, 'Gulf');
  assert.ok(blob, 'downloading the Gulf region should build a Blob');
  assert.match(countText, /in Gulf \(\d+ dated(?:, \d+ rolling \(list only\))?\)$/);

  const ics = blob._parts;
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), 'ICS must open with BEGIN:VCALENDAR');
  assert.match(ics, /^VERSION:2\.0\r\n/m, 'ICS must declare VERSION:2.0');
  assert.ok(ics.includes('PRODID:-//Dulabx Labs/'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), 'ICS must close with END:VCALENDAR');

  const lines = unfold(ics);
  const begin = lines.filter((l) => l === 'BEGIN:VEVENT').length;
  const end = lines.filter((l) => l === 'END:VEVENT').length;
  assert.strictEqual(begin, expected, `Gulf ICS should carry ${expected} VEVENTs`);
  assert.strictEqual(end, begin, 'every VEVENT must be closed');

  // Every physical line (after folding) must stay within the RFC 5545
  // 75-octet limit; logical lines may be longer and are folded onto
  // continuation lines that start with a space.
  ics.split('\r\n').forEach((l) => {
    assert.ok(l.length <= 75, 'ICS physical line exceeds 75 octets: ' + l);
  });

  // Events must be all-day (DTSTART;VALUE=DATE) and carry the funder link,
  // checked against the unfolded logical lines.
  assert.ok(lines.some((l) => /^DTSTART;VALUE=DATE:\d{8}$/.test(l)), 'all-day DTSTART present');
  assert.ok(lines.some((l) => /^URL:https:\/\//.test(l)), 'event URL present');
});

test('an EU ICS downloads for the EU region too (parity with Gulf)', () => {
  const booted = boot(null);
  const all = booted.api.getData();
  const expected = all.filter((g) => g.region === 'EU' && /^\d{4}-\d{2}-\d{2}$/.test(g.deadline)).length;
  assert.ok(expected > 0, 'there should be EU grants with open deadlines');

  const { blob } = downloadForRegion(booted, 'EU');
  const lines = unfold(blob._parts);
  const begin = lines.filter((l) => l === 'BEGIN:VEVENT').length;
  assert.strictEqual(begin, expected, `EU ICS should carry ${expected} VEVENTs`);
});

test('per-region buckets: Gulf groups every GCC state, EU stays separate, All is everything', () => {
  const { api } = boot(null);
  const data = [
    { id: 'g1', title: 'Saudi grant', funder: 'F', region: 'Saudi Arabia', deadline: '2099-01-01', url: 'https://example.org/sa' },
    { id: 'g2', title: 'UAE grant', funder: 'F', region: 'UAE', deadline: '2099-01-02', url: 'https://example.org/ae' },
    { id: 'g3', title: 'Qatar grant', funder: 'F', region: 'Qatar', deadline: '2099-01-03', url: 'https://example.org/qa' },
    { id: 'g4', title: 'Oman grant', funder: 'F', region: 'Oman', deadline: '2099-01-04', url: 'https://example.org/om' },
    { id: 'g5', title: 'Kuwait grant', funder: 'F', region: 'Kuwait', deadline: '2099-01-05', url: 'https://example.org/kw' },
    { id: 'g6', title: 'Bahrain grant', funder: 'F', region: 'Bahrain', deadline: '2099-01-06', url: 'https://example.org/bh' },
    { id: 'g7', title: 'GCC-wide grant', funder: 'F', region: 'GCC', deadline: '2099-01-07', url: 'https://example.org/gcc' },
    { id: 'g8', title: 'Rolling Gulf grant', funder: 'F', region: 'UAE', deadline: 'rolling', url: 'https://example.org/roll' },
    { id: 'e1', title: 'EU grant', funder: 'F', region: 'EU', deadline: '2099-02-01', url: 'https://example.org/eu' },
    { id: 'n1', title: 'Denmark grant', funder: 'F', region: 'Denmark', deadline: '2099-02-02', url: 'https://example.org/dk' },
    { id: 'n2', title: 'Norway grant', funder: 'F', region: 'Norway', deadline: '2099-02-03', url: 'https://example.org/no' },
    { id: 'n3', title: 'Finland grant', funder: 'F', region: 'Finland', deadline: '2099-02-04', url: 'https://example.org/fi' },
    { id: 'n4', title: 'Sweden grant', funder: 'F', region: 'Sweden', deadline: '2099-02-05', url: 'https://example.org/se' },
    { id: 'n5', title: 'Iceland grant', funder: 'F', region: 'Iceland', deadline: '2099-02-06', url: 'https://example.org/is' },
    { id: 'n6', title: 'Nordics-wide grant', funder: 'F', region: 'Nordics', deadline: '2099-02-07', url: 'https://example.org/nordics' },
    { id: 'n7', title: 'Rolling Nordic grant', funder: 'F', region: 'Norway', deadline: 'rolling', url: 'https://example.org/nordics' },
    { id: 'x1', title: 'Other region grant', funder: 'F', region: 'UK', deadline: '2099-03-01', url: 'https://example.org/uk' },
  ];

  // Bucket list: All first, then Gulf, Nordics, then the synthetic
  // closing-soon window, then every non-grouped region (EU, UK).
  const buckets = api.regionBuckets(data).map((b) => b.value).join(',');
  assert.strictEqual(buckets, ',Gulf,Nordics,closing-soon,EU,UK');

  // Gulf = all six states + the regional GCC label + the rolling row.
  const gulfIds = api.grantsForRegion(data, 'Gulf').map((g) => g.id).sort().join(',');
  assert.strictEqual(gulfIds, 'g1,g2,g3,g4,g5,g6,g7,g8');
  assert.ok(api.isGulfRegion('Saudi Arabia') && api.isGulfRegion('GCC'));
  assert.ok(!api.isGulfRegion('EU') && !api.isGulfRegion('UK'));

  // EU and unknown regions stay exact matches; All covers everything.
  assert.strictEqual(api.grantsForRegion(data, 'EU').map((g) => g.id).join(','), 'e1');
  assert.strictEqual(api.grantsForRegion(data, 'UK').map((g) => g.id).join(','), 'x1');
  assert.strictEqual(api.grantsForRegion(data, '').length, data.length);

  // Nordics = the five Nordic countries + the regional label + rolling row.
  const nordicsIds = api.grantsForRegion(data, 'Nordics').map((g) => g.id).sort().join(',');
  assert.strictEqual(nordicsIds, 'n1,n2,n3,n4,n5,n6,n7');
  assert.ok(api.isNordicRegion('Denmark') && api.isNordicRegion('Finland') && api.isNordicRegion('Nordic'));
  assert.ok(!api.isNordicRegion('EU') && !api.isNordicRegion('GCC') && !api.isNordicRegion('UK'));

  // Filenames carry the bucket slug; rolling rows never enter the ICS.
  assert.strictEqual(api.regionSlug('Gulf'), 'gulf');
  assert.strictEqual(api.regionSlug('Nordics'), 'nordics');
  assert.strictEqual(api.regionSlug('closing-soon'), 'closing-soon');
  assert.strictEqual(api.regionSlug('EU'), 'eu');
  assert.strictEqual(api.regionSlug(''), 'all');
  const gulfIcs = unfold(api.toICS(api.sorted(api.grantsForRegion(data, 'Gulf'))));
  assert.strictEqual(gulfIcs.filter((l) => l === 'BEGIN:VEVENT').length, 7,
    'Gulf ICS holds the 7 dated Gulf grants; the rolling one is listed but not downloaded');
  assert.ok(!gulfIcs.some((l) => l.includes('Rolling Gulf grant')));
  const nordicsIcs = unfold(api.toICS(api.sorted(api.grantsForRegion(data, 'Nordics'))));
  assert.strictEqual(nordicsIcs.filter((l) => l === 'BEGIN:VEVENT').length, 6,
    'Nordics ICS holds the 6 dated Nordic grants; the rolling one is listed but not downloaded');
  assert.ok(!nordicsIcs.some((l) => l.includes('Rolling Nordic grant')));
});

test('closing-soon bucket keeps only dated deadlines within 90 days, soonest-first', () => {
  const { api } = boot(null);
  // Build deadlines relative to the current date so the 90-day window
  // boundary stays valid no matter when the suite runs.
  function daysFromNow(n) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const within30 = daysFromNow(30);
  const within89 = daysFromNow(89);
  const beyond90 = daysFromNow(91);
  const past = daysFromNow(-1);

  // isClosingSoon: window is [today, today+90] inclusive, dated entries only.
  assert.ok(api.isClosingSoon(within30), '30 days out is closing soon');
  assert.ok(api.isClosingSoon(within89), '89 days out (boundary) is closing soon');
  assert.ok(!api.isClosingSoon(beyond90), '91 days out is NOT closing soon');
  assert.ok(!api.isClosingSoon(past), 'past deadlines are not closing soon');
  assert.ok(!api.isClosingSoon('rolling'), 'rolling is not closing soon');
  assert.ok(!api.isClosingSoon(''), 'blank deadline is not closing soon');

  // grantsForRegion('closing-soon') picks exactly the in-window dated grants.
  const data = [
    { id: 'c1', title: 'Soon EU', funder: 'F', region: 'EU', deadline: within30, url: 'https://example.org/s1' },
    { id: 'c2', title: 'Soon Gulf', funder: 'F', region: 'GCC', deadline: within89, url: 'https://example.org/s2' },
    { id: 'c3', title: 'Later EU', funder: 'F', region: 'EU', deadline: beyond90, url: 'https://example.org/s3' },
    { id: 'c4', title: 'Rolling GCC', funder: 'F', region: 'GCC', deadline: 'rolling', url: 'https://example.org/s4' },
  ];
  const closing = api.grantsForRegion(data, 'closing-soon');
  assert.strictEqual(closing.length, 2, 'only the two in-window dated grants match');
  assert.deepStrictEqual(closing.map((g) => g.id).sort(), ['c1', 'c2']);
});

test('live feed first paint offers All / Gulf / Nordics / EU / Closing-soon buckets with feed counts', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const values = booted.els.region.children.map((c) => c.value);
  assert.deepStrictEqual(values, ['', 'Gulf', 'Nordics', 'closing-soon', 'EU']);
  const labels = booted.els.region.children.map((c) => c.textContent);
  assert.strictEqual(labels[0], 'All regions (6)');
  assert.strictEqual(labels[1], 'Gulf (2)');
  assert.strictEqual(labels[2], 'Nordics (2)');
  assert.strictEqual(labels[3], 'Closing soon (next 90 days) (0)');
  assert.strictEqual(labels[4], 'EU (2)');
});

test('regionFromURL parses ?region= deep links and rejects unknown values', () => {
  const { api } = boot(null);
  assert.strictEqual(api.regionFromURL('?region=Gulf'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=nordics'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=EU'), 'EU');
  assert.strictEqual(api.regionFromURL('?region=eu'), 'EU');
  assert.strictEqual(api.regionFromURL('?region=closing-soon'), 'closing-soon');
  // A per-country value resolves to its canonical bucket (case-insensitive),
  // so the select, the table and the ICS download all agree.
  assert.strictEqual(api.regionFromURL('?region=Denmark'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=denmark'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=DENMARK'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=Norway'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=SaudiArabia'), 'SaudiArabia');
  assert.strictEqual(api.regionFromURL('?region=Saudi Arabia'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=saudi arabia'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=UAE'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=uae'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=Kuwait'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=Qatar'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=Oman'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=Bahrain'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=GCC'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=Nordic'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?foo=1&region=UK'), 'UK');
  assert.strictEqual(api.regionFromURL('?region=%20Gulf%20'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region='), '');
  assert.strictEqual(api.regionFromURL('?region=all'), '');
  assert.strictEqual(api.regionFromURL('?foo=1'), null);
  assert.strictEqual(api.regionFromURL(''), null);
  assert.strictEqual(api.regionFromURL(undefined), null);
  assert.strictEqual(api.regionFromURL('?region=Gulf&region=EU'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=%zz'), null);
  assert.strictEqual(api.regionFromURL('?region=..%2F..%2Fsecret'), '../../secret');
});

test('a valid ?region= deep link pre-selects its bucket and download', async () => {
  const booted = boot(liveResponse(LIVE), '?region=nordics');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(els.region.value, 'Nordics');
  assert.strictEqual(api.pendingRegion(), 'Nordics');
  assert.match(els.count.textContent, /in Nordics \(2 dated\)$/);
  const { blob } = downloadForRegion(booted, 'Nordics');
  const lines = unfold(blob._parts);
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 2,
    'Nordics ICS holds the dated Nordics-labelled and Denmark grants');
});

test('a ?region=<country> deep link resolves to its canonical bucket', async () => {
  // Denmark is a Nordics country: the select shows Nordics, the table and
  // the ICS cover the Nordics bucket.
  const dk = boot(liveResponse(LIVE), '?region=Denmark');
  await dk.api.ready;
  assert.strictEqual(dk.api.pendingRegion(), 'Nordics');
  assert.strictEqual(dk.els.region.value, 'Nordics');
  assert.match(dk.els.count.textContent, /in Nordics \(2 dated\)$/);
  const dkIcs = downloadForRegion(dk, 'Nordics');
  const dkLines = unfold(dkIcs.blob._parts);
  assert.strictEqual(dkLines.filter((l) => l === 'BEGIN:VEVENT').length, 2,
    'a Denmark link downloads the Nordics ICS');

  // Saudi Arabia is a Gulf country (case-insensitive).
  const sa = boot(liveResponse(LIVE), '?region=saudi%20arabia');
  await sa.api.ready;
  assert.strictEqual(sa.api.pendingRegion(), 'Gulf');
  assert.strictEqual(sa.els.region.value, 'Gulf');
  assert.match(sa.els.count.textContent, /in Gulf \(1 dated, 1 rolling \(list only\)\)$/);
  const saIcs = downloadForRegion(sa, 'Gulf');
  const saLines = unfold(saIcs.blob._parts);
  assert.strictEqual(saLines.filter((l) => l === 'BEGIN:VEVENT').length, 1,
    'a Saudi Arabia link downloads the Gulf ICS (dated GCC grant only)');

  // An unknown country-like value stays fail-closed.
  const bad = boot(liveResponse(LIVE), '?region=Atlantis');
  await bad.api.ready;
  assert.strictEqual(bad.api.pendingRegion(), 'Atlantis');
  assert.strictEqual(bad.api.invalidRegionFor(bad.api.getData(), 'Atlantis'), 'Atlantis');
  assert.match(bad.els.count.textContent, /^Unknown region "Atlantis"/);
});

test('an unknown ?region= is fail-closed: no rows, no ICS, until the reader picks a region', async () => {
  const booted = boot(liveResponse(LIVE), '?region=Atlantis');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(api.pendingRegion(), 'Atlantis');
  assert.strictEqual(api.invalidRegionFor(api.getData(), 'Atlantis'), 'Atlantis');
  assert.strictEqual(els.region.value, '');
  assert.match(els.count.textContent, /^Unknown region "Atlantis"/);
  assert.strictEqual(els.empty.hidden, true, 'the empty-state must not contradict the unknown-region message');
  const rows = renderTree(els).filter((el) => el.tagName === 'td');
  assert.strictEqual(rows.length, 0, 'an unknown region must not leak any grant rows');

  // The download is blocked while the deep link is invalid.
  els.download.fire('click');
  assert.strictEqual(booted.lastBlobRef(), null, 'no ICS may be built for an unknown region');

  // Picking a region in the select clears the bad deep link.
  els.region.value = 'EU';
  els.region.fire('change');
  assert.strictEqual(api.pendingRegion(), null);
  assert.match(els.count.textContent, /in EU \(2 dated\)$/);
  const { blob } = downloadForRegion(booted, 'EU');
  assert.ok(blob, 'downloads work again after a valid pick');
});

test('a region that only exists in the live feed is not rejected against the bundled copy', async () => {
  // The bundled snapshot has no Nordic rows, so ?region=Nordics first paints
  // as unknown; once the live feed lands the same link resolves.
  const booted = boot(liveResponse(LIVE), '?region=Nordics');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(els.region.value, 'Nordics');
  assert.match(els.count.textContent, /in Nordics \(2 dated\)$/);
  assert.strictEqual(api.invalidRegionFor(api.getData(), 'Nordics'), null);
});

test('region buckets give every bucket a distinct download filename (no slug collisions)', async () => {
  // Per-region downloads are separate files; if two buckets ever slugged to
  // the same name a user could download the wrong region under the right
  // name. Guard the slug space end-to-end (Gulf/Nordics/closing-soon are
  // special-cased, every other region is slugified).
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { api } = booted;
  const buckets = api.regionBuckets(api.getData());
  const filenames = buckets.map((b) => 'grant-deadlines-' + api.regionSlug(b.value) + '.ics');
  assert.strictEqual(new Set(filenames).size, filenames.length,
    'every bucket needs its own ICS filename: ' + filenames.join(', '));
  // The hand-named buckets keep their stable slugs.
  assert.strictEqual(api.regionSlug('Gulf'), 'gulf');
  assert.strictEqual(api.regionSlug('EU'), 'eu');
  assert.strictEqual(api.regionSlug('Nordics'), 'nordics');
  assert.strictEqual(api.regionSlug('closing-soon'), 'closing-soon');
  assert.strictEqual(api.regionSlug(''), 'all');
});

// --- shareable URL-hash state (#region=) + print summary -------------------

function textTree(el) {
  const out = [];
  walk(el, (n) => {
    if (n.textContent) out.push(String(n.textContent));
  });
  return out.join('\n');
}

test('hash state encodes, merges query-under-hash and fails closed', () => {
  const { api } = boot(null);
  assert.strictEqual(api.encodeHashState('Gulf'), '#region=Gulf');
  assert.strictEqual(api.encodeHashState(''), '#region=');
  assert.strictEqual(api.encodeHashState(api.BAD_HASH_VALUE), '');
  assert.strictEqual(api.encodeHashState(null), '');
  assert.strictEqual(api.encodeHashState('x'.repeat(81)), '');
  assert.strictEqual(api.shareQuery('Nordics'), '?region=Nordics');
  // Hash wins over the legacy query per field.
  assert.strictEqual(api.mergedRegion('?region=EU', '#region=Gulf'), 'Gulf');
  assert.strictEqual(api.mergedRegion('?region=EU', ''), 'EU');
  assert.strictEqual(api.mergedRegion('', '#region=nordics'), 'Nordics');
  assert.strictEqual(api.mergedRegion('', '#region=Denmark'), 'Nordics');
  assert.strictEqual(api.mergedRegion('', '#region=saudi%20arabia'), 'Gulf');
  assert.strictEqual(api.mergedRegion('', '#region='), '');
  assert.strictEqual(api.mergedRegion('', '#region=all'), '');
  assert.strictEqual(api.mergedRegion('', '#other=1'), null);
  assert.strictEqual(api.mergedRegion('', ''), null);
  assert.strictEqual(api.mergedRegion('', '#region=%zz'), api.BAD_HASH_VALUE);
  assert.strictEqual(api.mergedRegion('', '#region=' + 'x'.repeat(81)), api.BAD_HASH_VALUE);
  assert.strictEqual(api.rawRegion('#region=Gulf&x=1'), 'Gulf');
  assert.strictEqual(api.rawRegion('#nope=1'), null);
});

test('changing the region keeps the address bar in sync (hash + legacy query)', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, location } = booted;
  assert.strictEqual(location.hash, '#region=');
  assert.strictEqual(location.search, '?region=');
  els.region.value = 'Nordics';
  els.region.fire('change');
  assert.strictEqual(location.hash, '#region=Nordics');
  assert.strictEqual(location.search, '?region=Nordics');
  assert.strictEqual(api.currentHashRegion(), 'Nordics');
  assert.ok(api.shareUrlFor().endsWith('#region=Nordics'),
    'shareUrlFor appends the hash to the current href: ' + api.shareUrlFor());
});

test('a #region= hash link pre-selects its bucket and wins over ?region=', async () => {
  const booted = boot(liveResponse(LIVE), '?region=EU', '#region=nordics');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(api.pendingRegion(), 'Nordics');
  assert.strictEqual(els.region.value, 'Nordics');
  assert.match(els.count.textContent, /in Nordics \(2 dated\)$/);
  const { blob } = downloadForRegion(booted, 'Nordics');
  assert.strictEqual(unfold(blob._parts).filter((l) => l === 'BEGIN:VEVENT').length, 2);
});

test('applyHashState re-applies on hashchange and ignores plain anchors', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, location } = booted;
  assert.strictEqual(api.applyHashState('#region=EU'), true);
  assert.strictEqual(api.pendingRegion(), 'EU');
  assert.strictEqual(els.region.value, 'EU');
  assert.match(els.count.textContent, /in EU \(2 dated\)$/);
  assert.strictEqual(api.applyHashState('#calendar'), false, 'a plain anchor must not change state');
  assert.strictEqual(els.region.value, 'EU');
  // Malformed hash fails closed: empty list, honest message, no leak.
  assert.strictEqual(api.applyHashState('#region=%zz'), true);
  assert.strictEqual(api.pendingRegion(), api.BAD_HASH_VALUE);
  assert.match(els.count.textContent, /^Unknown region /);
  assert.strictEqual(renderTree(els).filter((el) => el.tagName === 'td').length, 0);
  // Picking a region recovers.
  els.region.value = 'Gulf';
  els.region.fire('change');
  assert.strictEqual(api.pendingRegion(), null);
  assert.strictEqual(location.hash, '#region=Gulf');
});

test('copy link writes the shareable hash URL to the clipboard', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, navigator } = booted;
  els.region.value = 'Gulf';
  els.region.fire('change');
  const res = await api.copyShareLink();
  assert.strictEqual(res.ok, true);
  assert.ok(res.url.endsWith('#region=Gulf'), 'copied link carries the hash: ' + res.url);
  assert.strictEqual(navigator.clipboard.copied, res.url);
  assert.match(els['share-note'].textContent, /Share link copied/);
  // The button is wired the same way.
  els.region.value = 'EU';
  els.region.fire('change');
  els['copy-link'].fire('click');
  assert.ok(navigator.clipboard.copied.endsWith('#region=EU'));
});

test('print summary mirrors the visible rows, https-only, fail-closed', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, window } = booted;
  els.region.value = 'EU';
  els.region.fire('change');
  const text = api.printSummaryText();
  assert.match(text, /Grant Deadline Calendar/);
  assert.match(text, /2 dated deadlines in EU/);
  assert.match(text, /Live EU, grant; one/);
  assert.match(text, /Official page: https:\/\/ec\.europa\.eu\/live-1/);
  // The javascript: grant is text in print too, never a link line.
  assert.match(text, /Evil grant/);
  assert.ok(!text.includes('javascript:'), 'print text must not carry a javascript: url');
  // The print sheet renders via textContent from the same rows.
  const sheet = textTree(els['print-area']);
  assert.match(sheet, /Live EU, grant; one/);
  const sheetLinks = [];
  walk(els['print-area'], (n) => { if (n.tagName === 'a') sheetLinks.push(n.href); });
  assert.ok(sheetLinks.every((h) => String(h).startsWith('https://')), sheetLinks.join(','));
  assert.ok(!sheetLinks.some((h) => String(h).includes('Evil')));

  // Rolling rows stay listed as rolling, never dated.
  els.region.value = 'Gulf';
  els.region.fire('change');
  assert.match(api.printSummaryText(), /\+1 rolling, listed only/);
  assert.match(api.printSummaryText(), /Rolling Saudi grant — Saudi Funder \(rolling\)/);

  // Unknown region: the sheet is the honest empty state, no other rows leak.
  const bad = boot(liveResponse(LIVE), '?region=Atlantis');
  await bad.api.ready;
  assert.match(bad.api.printSummaryText(), /Unknown region "Atlantis"/);
  assert.ok(!bad.api.printSummaryText().includes('Live EU'),
    'an unknown region must not print another region\'s grants');

  // The Print button regenerates the sheet and calls window.print.
  els.region.value = 'Nordics';
  els.region.fire('change');
  const before = window.printCalls || 0;
  els['print-summary'].fire('click');
  assert.strictEqual(window.printCalls, before + 1);
  assert.match(textTree(els['print-area']), /Nordics/);
});

test('index.html ships the copy/print controls and the print stylesheet', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  ['id="copy-link"', 'id="print-summary"', 'id="share-note"', 'id="print-area"',
    'Copy share link', 'Print one-page summary', '@media print'].forEach((needle) => {
    assert.ok(html.includes(needle), 'index.html must contain ' + needle);
  });
});
