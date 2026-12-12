'use strict';
// Generates the published per-region ICS feeds in ../feeds/ (gulf.ics,
// eu.ics, nordics.ics, all.ics, closing-soon.ics) — static, subscribable
// snapshots of the live
// GrantScout dataset, regenerated daily by .github/workflows/regen-ics-feeds.yml
// and by hand at ship time:
//
//   node grant-calendar/scripts/generate-feeds.js
//   node grant-calendar/scripts/generate-feeds.js --require-live
//
// --require-live is the scheduled path: a failed/empty live fetch exits
// non-zero instead of silently publishing the stale bundled copy, so a
// broken upstream feed fails the workflow loudly rather than freezing
// the published feeds at an old snapshot.
//
// The bucket rules are NOT reimplemented here: this loads the real
// calendar.js against a minimal DOM stub and reuses its normalizeItems,
// grantsForRegion, sorted and toICS, so a published feed can never drift
// from what the calendar page downloads in-browser. The data goes through
// the same pipeline as the page's live path (normalize, then dedupe by id);
// if the live fetch fails the bundled grants.js / grants-gcc.js fallback
// arrays are used instead, exactly like the page.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FEEDS = [
  { bucket: 'Gulf', slug: 'gulf', label: 'Gulf' },
  { bucket: 'EU', slug: 'eu', label: 'EU' },
  { bucket: 'Nordics', slug: 'nordics', label: 'Nordics' },
];
// All-regions feed: the same data the page shows for "All regions"
// (grantsForRegion(data, '') returns every row), so subscribers who do
// not care about region get one feed with every dated deadline.
const ALL_FEED = { bucket: '', slug: 'all', label: 'All regions' };
const CLOSING_SOON = { slug: 'closing-soon', label: 'Closing soon (next 30 days)', days: 30 };

function stubElement() {
  return {
    value: '',
    textContent: '',
    hidden: false,
    className: '',
    href: '',
    rel: '',
    children: [],
    listeners: {},
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    click() {},
    remove() {},
    setAttribute() {},
    style: {},
  };
}

// Load the real calendar.js with a DOM stub and no fetch (so its bundled
// path resolves immediately and stays offline). Returns window.GrantCalendar.
function loadCalendar() {
  const window = { console: { warn() {} } };
  const els = {};
  const document = {
    getElementById: (id) => { if (!els[id]) els[id] = stubElement(); return els[id]; },
    createElement: () => stubElement(),
    body: stubElement(),
  };
  const sandbox = {
    window,
    document,
    location: { search: '' },
    console: { warn() {}, log() {}, error() {} },
    Date,
  };
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', 'calendar.js'), 'utf8'),
    appCtx,
    { filename: 'calendar.js' }
  );
  return window.GrantCalendar;
}

// Mirror calendar.js combineGrants(items, []): first occurrence by id wins.
function dedupeById(items) {
  const seen = {};
  const out = [];
  (items || []).forEach((g) => {
    if (!seen[g.id]) { seen[g.id] = true; out.push(g); }
  });
  return out;
}

// Name the published calendar for subscribers (Google/Apple/Outlook show
// X-WR-CALNAME / NAME instead of the file name). Inserted after
// METHOD:PUBLISH so the VEVENT block from calendar.js stays untouched.
function withCalendarName(ics, label) {
  const lines = String(ics).split('\r\n');
  const at = lines.indexOf('METHOD:PUBLISH');
  if (at === -1) throw new Error('ICS has no METHOD:PUBLISH line to anchor the calendar name');
  const name = 'Dulabx Grant Deadlines — ' + label;
  lines.splice(at + 1, 0, 'X-WR-CALNAME:' + name, 'NAME:' + name);
  return lines.join('\r\n');
}

// Build all three feeds from normalized data with the exact route the page
// uses for a download: sorted(grantsForRegion(...)) into toICS (which drops
// rolling entries). Returns [{bucket, slug, label, count, ics}].
function buildFeeds(api, data) {
  return FEEDS.map((f) => {
    const grants = api.sorted(api.grantsForRegion(data, f.bucket));
    const dated = grants.filter((g) => api.isISODate(g.deadline));
    let ics = withCalendarName(api.toICS(grants), f.label);
    if (!ics.endsWith('\r\n')) ics += '\r\n';
    return { bucket: f.bucket, slug: f.slug, label: f.label, count: dated.length, ics };
  });
}

// Its slug 'all' matches calendar.js regionSlug('') so the published
// feed and the page's own download share one naming scheme.
function buildAllFeed(api, data) {
  const grants = api.sorted(api.grantsForRegion(data, ALL_FEED.bucket));
  const dated = grants.filter((g) => api.isISODate(g.deadline));
  let ics = withCalendarName(api.toICS(grants), ALL_FEED.label);
  if (!ics.endsWith('\r\n')) ics += '\r\n';
  return { bucket: ALL_FEED.bucket, slug: ALL_FEED.slug, label: ALL_FEED.label, count: dated.length, ics };
}

async function loadLive(api) {
  if (typeof fetch !== 'function') throw new Error('fetch is not available in this Node runtime');
  const res = await fetch(api.FEED_URL);
  if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
  const items = api.normalizeItems(await res.json());
  if (!items || items.length === 0) throw new Error('grant feed returned no usable deadlines');
  return dedupeById(items);
}

function loadBundled(api) {
  const window = {};
  const ctx = vm.createContext({ window, console });
  ['grants.js', 'grants-gcc.js'].forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  });
  const raw = (window.DEADLINE_GRANTS || []).concat(window.GCC_DEADLINE_GRANTS || []);
  return dedupeById(api.normalizeItems(raw) || []);
}

// Closing-soon feed: every dated grant closing within the next 30 days
// (today .. today+30 inclusive), across all regions, soonest first. Uses
// calendar.js sorted() + toICS() like the regional feeds, so the ICS format
// and the 75-octet folding stay identical.
function buildClosingSoon(api, data) {
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date();
  soon.setUTCDate(soon.getUTCDate() + CLOSING_SOON.days);
  const soonStr = soon.toISOString().slice(0, 10);
  const grants = api.sorted(
    data.filter((g) => api.isISODate(g.deadline) && g.deadline >= today && g.deadline <= soonStr)
  );
  const ics = withCalendarName(api.toICS(grants), CLOSING_SOON.label);
  return {
    slug: CLOSING_SOON.slug,
    label: CLOSING_SOON.label,
    count: grants.length,
    ics: ics.endsWith('\r\n') ? ics : ics + '\r\n',
  };
}

async function main(argv) {
  const requireLive = (argv || process.argv.slice(2)).includes('--require-live');
  const api = loadCalendar();
  let data;
  let source;
  try {
    data = await loadLive(api);
    source = api.FEED_URL;
  } catch (err) {
    if (requireLive) {
      throw new Error('Live GrantScout feed required but unavailable (' + (err && err.message) + '), refusing to publish the bundled copy');
    }
    console.warn('Live GrantScout feed unavailable (' + (err && err.message) + '), using the bundled copy.');
    data = loadBundled(api);
    source = 'bundled grants.js/grants-gcc.js';
  }
  const outDir = path.join(__dirname, '..', 'feeds');
  fs.mkdirSync(outDir, { recursive: true });
  buildFeeds(api, data).forEach((f) => {
    fs.writeFileSync(path.join(outDir, f.slug + '.ics'), f.ics);
    console.log(f.slug + '.ics: ' + f.count + ' events (source: ' + source + ')');
  });
  const all = buildAllFeed(api, data);
  fs.writeFileSync(path.join(outDir, all.slug + '.ics'), all.ics);
  console.log(all.slug + '.ics: ' + all.count + ' events (source: ' + source + ')');
  const closing = buildClosingSoon(api, data);
  fs.writeFileSync(path.join(outDir, closing.slug + '.ics'), closing.ics);
  console.log(closing.slug + '.ics: ' + closing.count + ' events (source: ' + source + ')');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { FEEDS, ALL_FEED, buildAllFeed, loadCalendar, buildFeeds, loadLive, loadBundled, withCalendarName, dedupeById, main, CLOSING_SOON, buildClosingSoon };
