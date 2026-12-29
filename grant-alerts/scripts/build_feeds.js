'use strict';
// Builds the published per-region alert feeds for grant-alerts:
// feeds/<gulf|eu|nordics>.atom + feeds/<gulf|eu|nordics>.ics — static,
// subscribable Atom + ICS snapshots of the next-30-days closing list, one
// pair per region bucket (the same Gulf/EU/Nordics buckets the page's
// calendar deep links use). Data comes from the GrantScout dataset: the
// live grants.json by default, or a local grants.json path. Regenerate at
// ship time:
//
//   node grant-alerts/scripts/build_feeds.js [path-to-grants.json] [YYYY-MM-DD]
//
// The bucket rules and the ICS writer are NOT reimplemented here: this
// loads the real alerts.js against a minimal DOM stub and reuses
// rawItems/grantsForRegion/toICS, so a published feed can never drift
// from what the page shows. A bucket with no grants in the window is not
// published (any stale files are removed), so every published feed lists
// at least one live call; the feed links in index.html between the
// markers are rewritten to match.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FEEDS = [
  { bucket: 'Gulf', slug: 'gulf', label: 'Gulf' },
  { bucket: 'EU', slug: 'eu', label: 'EU' },
  { bucket: 'Nordics', slug: 'nordics', label: 'Nordics' },
];
const BEGIN_MARK = '<!-- grant-alerts-feeds:begin -->';
const END_MARK = '<!-- grant-alerts-feeds:end -->';
const PAGE = 'https://dulabx-company.github.io/labs/grant-alerts/?region=';

// --- Load the real alerts.js (bundled path, no fetch) ----------------------
// Same approach as grant-calendar/scripts/generate-feeds.js: the page's own
// pipeline, not a copy of it.
function stubElement() {
  const el = {
    tagName: 'div',
    value: '',
    textContent: '',
    hidden: false,
    className: '',
    href: '',
    rel: '',
    children: [],
    listeners: {},
    style: {},
  };
  el.append = function (...kids) { this.children.push(...kids); };
  el.appendChild = function (k) { this.children.push(k); return k; };
  el.addEventListener = function (ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); };
  el.setAttribute = function () {};
  el.replaceChildren = function (...kids) { this.children.length = 0; this.children.push(...kids); };
  el.remove = function () {};
  // A real element clears its children when textContent='' is assigned.
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  return el;
}

function loadApi() {
  const window = {};
  window.addEventListener = function () {};
  window.location = { search: '', hash: '', pathname: '/labs/grant-alerts/',
    href: 'https://dulabx-company.github.io/labs/grant-alerts/' };
  const els = {};
  ['rows', 'count', 'empty', 'hint', 'scope', 'region', 'calendar-link',
   'ics-download', 'ics-hint',
   'ics-builder-region', 'ics-builder-window', 'ics-builder-download', 'ics-builder-hint',
   'subscribe-form', 'subscribe-email', 'subscribe-status', 'subscribe-remove',
   'copy-link', 'share-note', 'print-summary', 'print-area'
  ].forEach((id) => { els[id] = stubElement(); });
  const document = {
    getElementById: (id) => els[id],
    createElement: () => stubElement(),
    createTextNode: (t) => { const n = stubElement(); n.textContent = String(t); return n; },
    body: stubElement(),
  };
  const sandbox = { window, document, console, Date, URLSearchParams, Promise };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'grants.js'), 'utf8'), ctx, { filename: 'grants.js' });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'alerts.js'), 'utf8'), ctx, { filename: 'alerts.js' });
  return window.GrantAlerts;
}

// --- Generation ------------------------------------------------------------
// One feed per bucket: that bucket's dated grants closing in
// [base, base + WINDOW_DAYS] (both ends inclusive) — the page's digest
// window for the next 30 days, soonest first.
function buildFeeds(api, raw, base) {
  const items = api.rawItems(raw);
  if (!items || items.length === 0) throw new Error('grant dataset carried no usable dated grants');
  const horizon = api.addDays(base, api.WINDOW_DAYS);
  return FEEDS.map((f) => ({
    bucket: f.bucket,
    slug: f.slug,
    label: f.label,
    grants: api.grantsForRegion(items, f.bucket).filter(
      (g) => g.deadline >= base && g.deadline <= horizon
    ),
  })).map((f) => Object.assign(f, { count: f.grants.length }));
}

// Same shape as grant-calendar's published feeds: the page's toICS output
// plus a subscriber-visible calendar name, so Google/Apple/Outlook show
// "Dulabx Grant Alerts — Gulf" instead of the file name.
function icsFor(api, f, grants) {
  const lines = api.toICS(grants).split('\r\n');
  const at = lines.indexOf('METHOD:PUBLISH');
  if (at === -1) throw new Error('toICS output has no METHOD:PUBLISH line to anchor the calendar name');
  const name = 'Dulabx Grant Alerts — ' + f.label;
  lines.splice(at + 1, 0, 'X-WR-CALNAME:' + name, 'NAME:' + name);
  return lines.join('\r\n');
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Well-formed Atom 1.0: one entry per grant. Only https funder links pass
// safeHref and become <link>; every entry carries the deadline and the
// dataset provenance in <summary>.
function atomFor(api, f, grants, generated) {
  const baseId = 'urn:dulabx-labs:grant-alerts:' + f.slug;
  const out = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <id>' + baseId + '</id>',
    '  <title>Dulabx Grant Alerts — ' + xmlEscape(f.label) + ' (closing in the next 30 days)</title>',
    '  <subtitle>Grants closing in the next 30 days in the ' + xmlEscape(f.label) +
      ' region, from the GrantScout public dataset; confirm every date with the funder.</subtitle>',
    '  <updated>' + generated + '</updated>',
    '  <link rel="alternate" href="' + xmlEscape(PAGE + f.bucket) + '"/>',
    '  <generator>Dulabx Labs grant-alerts</generator>',
  ];
  grants.forEach((g) => {
    out.push(
      '  <entry>',
      '    <id>' + baseId + ':' + xmlEscape(g.id) + '</id>',
      '    <title>' + xmlEscape(g.title) + '</title>',
    );
    const href = api.safeHref(g.url);
    if (href) out.push('    <link rel="alternate" href="' + xmlEscape(href) + '"/>');
    out.push(
      '    <updated>' + g.deadline + 'T00:00:00Z</updated>',
      '    <summary>' + xmlEscape(g.funder + ' — ' + g.region + '. Deadline ' + g.deadline +
        '. Source dataset: GrantScout (Dulabx).') + '</summary>',
      '  </entry>',
    );
  });
  out.push('</feed>');
  return out.join('\n') + '\n';
}

// The links block in index.html: one line per published feed (only buckets
// that carry grants in the window), rewritten by every run so the page
// never points at a feed that no longer exists.
function feedLinksBlock(feeds, base, horizon) {
  const published = feeds.filter((f) => f.count > 0);
  const lines = published.map((f) =>
    '<p class="feed-links"><strong>' + f.label + '</strong> — ' + f.count +
    ' grant' + (f.count === 1 ? '' : 's') + ' closing ' + base + ' to ' + horizon +
    ': <a href="feeds/' + f.slug + '.atom">Atom</a> · <a href="feeds/' + f.slug +
    '.ics">ICS</a></p>');
  if (lines.length === 0) {
    lines.push('<p class="feed-links">No region has grants closing in the window yet, so no feed is published.</p>');
  }
  return BEGIN_MARK + '\n  ' + lines.join('\n  ') + '\n' + END_MARK;
}

function writeFeeds(api, raw, base, horizon, outDir, indexHtml) {
  const feeds = buildFeeds(api, raw, base);
  fs.mkdirSync(outDir, { recursive: true });
  const generated = new Date().toISOString();
  FEEDS.forEach((f) => {
    const built = feeds.find((x) => x.slug === f.slug);
    if (built.count > 0) {
      fs.writeFileSync(path.join(outDir, f.slug + '.ics'), icsFor(api, built, built.grants) + '\n');
      fs.writeFileSync(path.join(outDir, f.slug + '.atom'), atomFor(api, built, built.grants, generated));
      console.log(f.slug + ': ' + built.count + ' grants (atom + ics)');
    } else {
      // Fail closed: an empty bucket is not published, and the stale
      // snapshot is removed so no reader subscribes to a dead feed.
      ['ics', 'atom'].forEach((ext) => {
        const p = path.join(outDir, f.slug + '.' + ext);
        if (fs.existsSync(p)) { fs.unlinkSync(p); console.log(f.slug + ': empty in window, removed stale ' + f.slug + '.' + ext); }
      });
    }
  });
  const html = fs.readFileSync(indexHtml, 'utf8');
  const at = html.indexOf(BEGIN_MARK);
  const stop = html.indexOf(END_MARK);
  if (at === -1 || stop === -1 || stop < at) {
    throw new Error('index.html is missing the ' + BEGIN_MARK + '/' + END_MARK + ' markers');
  }
  fs.writeFileSync(indexHtml, html.slice(0, at) + feedLinksBlock(feeds, base, horizon) +
    '\n' + html.slice(stop + END_MARK.length));
  return feeds;
}

async function main(argv) {
  argv = argv || process.argv.slice(2);
  if (argv.length > 2) throw new Error('usage: node build_feeds.js [path-to-grants.json] [YYYY-MM-DD]');
  const api = loadApi();
  let raw;
  let source;
  if (argv[0]) {
    const p = path.resolve(argv[0]);
    raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    source = p;
  } else {
    const res = await fetch(api.FEED_URL);
    if (!res.ok) throw new Error('live grant feed HTTP ' + res.status);
    raw = await res.json();
    source = api.FEED_URL;
  }
  let base = new Date().toISOString().slice(0, 10);
  if (argv[1]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(argv[1])) throw new Error('base date must be YYYY-MM-DD, got ' + argv[1]);
    base = argv[1];
  }
  const horizon = api.addDays(base, api.WINDOW_DAYS);
  const here = path.join(__dirname, '..');
  const feeds = writeFeeds(api, raw, base, horizon, path.join(here, 'feeds'), path.join(here, 'index.html'));
  console.log('published ' + feeds.filter((f) => f.count > 0).length + '/' + FEEDS.length +
    ' region feeds, window ' + base + ' .. ' + horizon + ' (source: ' + source + ')');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('error: ' + (err && err.message));
    process.exit(1);
  });
}

module.exports = { FEEDS, BEGIN_MARK, END_MARK, PAGE, loadApi, buildFeeds, icsFor, atomFor, feedLinksBlock, writeFeeds, xmlEscape };
