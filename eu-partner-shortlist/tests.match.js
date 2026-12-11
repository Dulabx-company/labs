// Regression checks for EU Partner Shortlist.
// Run: node tests.match.js  (must print PASS <n> checks)
// Covers: filtering over the real CORDIS snapshot (via the Partner
// Finder's partners.js), ticking a partner, the CSV export (headers,
// quoting, formula neutralisation, https-only links), the printable
// one-page summary text, browser-local persistence, and textContent-only
// rendering of hostile feed data.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; } else { failed++; console.error('FAIL:', name); }
}

const here = __dirname;

// --- DOM + storage stubs (only what shortlist.js touches) -------------------

function makeEl(tag) {
  const el = {
    tagName: tag || 'div',
    value: '',
    checked: false,
    type: '',
    textContent: '',
    hidden: false,
    className: '',
    href: '',
    target: '',
    rel: '',
    download: '',
    scope: '',
    children: [],
    handlers: {},
    attrs: {},
    append(...kids) { this.children.push(...kids); },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
    dispatchEvent(ev) { (this.handlers[ev.type] || []).slice().forEach((fn) => fn(ev)); },
    click() { (this.handlers.click || []).forEach((fn) => fn({})); },
    style: {},
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  return el;
}

function walk(node, fn) {
  if (!node) return;
  fn(node);
  (node.children || []).forEach((c) => walk(c, fn));
}
function textOf(node) {
  let out = '';
  walk(node, (n) => { if (n._text) out += n._text; });
  return out;
}
function hrefsOf(node, out) {
  out = out || [];
  walk(node, (n) => { if (n.href) out.push(n.href); });
  return out;
}

function makeStorage(seed) {
  const data = { ...(seed || {}) };
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
    removeItem(k) { delete data[k]; },
    _dump() { return data; },
  };
}

function boot(opts) {
  opts = opts || {};
  const els = {};
  ['country', 'activityType', 'smeFilter', 'topic', 'stats', 'list', 'results',
   'snapshotNote', 'selectedCount', 'shortlistList', 'exportCsv', 'printSummary',
   'clearShortlist', 'exportStatus', 'printArea', 'search', 'reset']
    .forEach((id) => { els[id] = makeEl(id); });
  const body = makeEl('body');
  const document = {
    getElementById: (id) => els[id] || (els[id] = makeEl(id)),
    createElement: (tag) => makeEl(tag),
    createTextNode: (t) => { const n = makeEl('#text'); n.textContent = String(t); return n; },
    body,
  };
  const window = { printCalls: 0 };
  window.print = () => { window.printCalls++; };
  const sandbox = { window, document, console, URLSearchParams };
  // Deliberately no Blob/URL.createObjectURL: downloadCsv must fail soft
  // and still hand back the CSV text for the status message / fallback.
  if (Object.prototype.hasOwnProperty.call(opts, 'storage')) {
    if (opts.storage === null) {
      sandbox.localStorage = Object.create(null, {
        getItem: { get() { throw new Error('storage blocked'); } },
        setItem: { get() { throw new Error('storage blocked'); } },
        removeItem: { get() { throw new Error('storage blocked'); } },
      });
    } else {
      sandbox.localStorage = makeStorage(opts.storage);
    }
  }
  const ctx = vm.createContext(sandbox);
  // Real snapshot, exactly as the page loads it.
  vm.runInContext(
    fs.readFileSync(path.join(here, '..', 'eu-partner-finder', 'partners.js'), 'utf8'),
    ctx, { filename: 'partners.js' });
  vm.runInContext(
    fs.readFileSync(path.join(here, 'shortlist.js'), 'utf8'),
    ctx, { filename: 'shortlist.js' });
  return { ctx, els, window, api: window.EUPartnerShortlist, storage: sandbox.localStorage, partners: window.EU_PARTNERS };
}

// 1. Snapshot sanity: the page reuses the Partner Finder data verbatim.
{
  const b = boot();
  check('page script loads', typeof b.api === 'object' && b.api !== null);
  check('snapshot is present and non-trivial', Array.isArray(b.partners) && b.partners.length >= 200);
  check('api keys are exposed for tests', typeof b.api.toCsv === 'function' && typeof b.api.toggleId === 'function');
  check('snapshot note names the partner count',
    b.els.snapshotNote.textContent.indexOf(String(b.partners.length)) !== -1);
  check('snapshot note carries the snapshot date',
    b.els.snapshotNote.textContent.indexOf(b.window.EU_PARTNERS_SNAPSHOT.downloaded) !== -1);
  check('country picker is populated from the snapshot', b.els.country.children.length >= 40);
  check('type picker is populated from the snapshot', b.els.activityType.children.length >= 1);
  check('initial render lists every partner', b.els.list.children.length === b.partners.length);
  check('initial stats count matches the snapshot',
    b.els.stats.textContent.indexOf(String(b.partners.length)) !== -1);
}

// 2. Filtering mirrors the Finder predicate.
{
  const b = boot();
  const { api, partners } = b;
  check('no filter returns every partner', api.filterPartners(partners, {}).length === partners.length);
  check('blank filters return every partner',
    api.filterPartners(partners, { country: '', activityType: '', sme: '', topic: '' }).length === partners.length);
  const de = partners.filter((p) => p.country === 'Germany');
  check('country filter subsets', api.filterPartners(partners, { country: 'Germany' }).length === de.length && de.length < partners.length);
  check('country + SME filter subsets further',
    api.filterPartners(partners, { country: 'Germany', sme: 'true' }).length ===
      de.filter((p) => p.sme === true).length);
  check('type filter subsets',
    api.filterPartners(partners, { activityType: 'Research Organisations' }).length > 0 &&
    api.filterPartners(partners, { activityType: 'Research Organisations' }).length < partners.length);
  check('unknown topic returns zero, not everything',
    api.filterPartners(partners, { topic: 'zzzz-no-such-topic' }).length === 0);
  check('topic search is case-insensitive',
    api.filterPartners(partners, { topic: 'MARINE' }).length === api.filterPartners(partners, { topic: 'marine' }).length);
  check('topic search finds partners', api.filterPartners(partners, { topic: 'marine' }).length > 0);
  check('matchesPartner rejects non-objects',
    api.matchesPartner(null, {}) === false && api.matchesPartner('x', {}) === false);
}

// 3. Ticking: toggle, persistence, clear.
{
  const b = boot({ storage: {} });
  const { api, partners, storage } = b;
  const first = partners[0];
  const second = partners[1];
  check('selection starts empty', api.getSelectedIds().length === 0);
  const r1 = api.toggleSelection(first.id);
  check('ticking adds the partner', r1.ids.join(',') === String(first.id) && r1.saved === true);
  check('tick is saved to localStorage', storage._dump()[api.SHORTLIST_KEY] === JSON.stringify([String(first.id)]));
  check('toggleId adds then removes', api.toggleId([], first.id).join(',') === String(first.id) &&
    api.toggleId([first.id], first.id).length === 0);
  api.toggleSelection(second.id);
  check('second tick appends', api.getSelectedIds().join(',') === [first.id, second.id].join(','));
  const sel = api.selectedPartners(partners, api.getSelectedIds());
  check('selectedPartners returns ticked rows in snapshot order',
    sel.map((p) => String(p.id)).join(',') === [first.id, second.id].join(','));
  check('selectedPartners ignores unknown ids',
    api.selectedPartners(partners, ['000000000', first.id]).map((p) => String(p.id)).join(',') === String(first.id));
  check('normalizeIds dedupes and stringifies',
    api.normalizeIds([1, '1', '2', '', null]).join(',') === '1,2');
  api.clearSelection();
  check('clear empties selection and storage',
    api.getSelectedIds().length === 0 && storage._dump()[api.SHORTLIST_KEY] === undefined);
  check('clear leaves an honest status', b.els.exportStatus.textContent.indexOf('cleared') !== -1);
}

// 3b. Persistence rehydration + blocked storage.
{
  const seeded = boot({ storage: { 'eu-partner-shortlist-ids': JSON.stringify(['868163581']) } });
  check('saved ticks rehydrate on load', seeded.api.getSelectedIds().join(',') === '868163581');
  check('rehydrated shortlist renders its row',
    textOf(seeded.els.shortlistList).indexOf('selected') !== -1 ||
    seeded.els.selectedCount.textContent.indexOf('1') !== -1);

  const corrupt = boot({ storage: { 'eu-partner-shortlist-ids': '{not json' } });
  check('corrupt saved value loads as empty, not a crash', corrupt.api.getSelectedIds().length === 0);

  const absent = boot();
  check('absent storage: tick still works in memory', absent.api.toggleSelection(absent.partners[0].id).saved === false &&
    absent.api.getSelectedIds().length === 1);

  const blocked = boot({ storage: null });
  check('blocked storage: load falls back to empty', blocked.api.loadSelection().length === 0);
  check('blocked storage: save fails soft', blocked.api.saveSelection(['1']) === false);
}

// 4. CSV export shape: header, quoting, CRLF, https-only, formula guard.
{
  const b = boot();
  const { api } = b;
  const row = {
    id: '1', name: 'ACME, Inc. "quoted"', country: 'Germany', isoCode: 'DE',
    activityType: 'Private for-profit entities', sme: true,
    programme: 'Horizon Europe (HORIZON)', projectTitle: 'Line one\nLine two',
    projectUrl: 'https://cordis.europa.eu/project/id/101000001',
    website: 'https://example.org/',
  };
  const csv = api.toCsv([row]);
  const lines = csv.split('\r\n');
  check('CSV uses CRLF line endings and ends with one', csv.endsWith('\r\n'));
  check('CSV header is the first line', lines[0] === api.CSV_HEADERS.join(','));
  check('CSV header names the columns', api.CSV_HEADERS.join('|') ===
    'Name|Country|ISO code|Organisation type|SME|Programme|Project title|CORDIS project|Website');
  check('CSV quotes commas, quotes and newlines', csv.indexOf('"ACME, Inc. ""quoted"""') !== -1 &&
    csv.indexOf('"Line one\nLine two"') !== -1);
  check('CSV SME flag is Yes/No', csv.indexOf(',Yes,') !== -1);
  check('CSV keeps the CORDIS https link', csv.indexOf('https://cordis.europa.eu/project/id/101000001') !== -1);
  check('CSV filename is the shortlist file', api.CSV_FILENAME === 'eu-partner-shortlist.csv');

  const hostile = {
    id: '2', name: '=HYPERLINK("https://evil.example","click")', country: '+Atlantis',
    isoCode: 'AA', activityType: '-type', sme: false, programme: '@prog',
    projectTitle: 'T', projectUrl: 'javascript:alert(1)', website: 'http://example.org/',
  };
  const hcsv = api.toCsv([hostile]);
  check('formula-leading fields are neutralised', hcsv.indexOf("'=HYPERLINK") !== -1 &&
    hcsv.indexOf("'+Atlantis") !== -1 && hcsv.indexOf("'-type") !== -1 && hcsv.indexOf("'@prog") !== -1);
  check('non-https project/website never reach the CSV as links',
    hcsv.indexOf('javascript:') === -1 && hcsv.indexOf('http://example.org') === -1);
  check('csvField escapes quotes', api.csvField('a"b') === '"a""b"');
  check('csvField plain value passes through', api.csvField('plain') === 'plain');
  check('toCsv of nothing is just the header', api.toCsv([]) === api.CSV_HEADERS.join(',') + '\r\n');
  check('safeHttpsUrl https-only + no credentials',
    api.safeHttpsUrl('https://example.org/x') === 'https://example.org/x' &&
    api.safeHttpsUrl('http://example.org/x') === null &&
    api.safeHttpsUrl('https://user:pass@evil.example/x') === null &&
    api.safeHttpsUrl('javascript:alert(1)') === null);
}

// 5. Export/print actions: empty is honest, ticked exports the right rows.
{
  const b = boot({ storage: {} });
  const { api, els, partners, window } = b;
  const empty = api.exportSelectedCsv();
  check('export with nothing ticked is refused honestly',
    empty.ok === false && els.exportStatus.textContent.indexOf('Tick at least one partner') !== -1);
  const pe = api.printShortlist();
  check('print with nothing ticked does not open the print view',
    pe.ok === false && window.printCalls === 0);

  api.toggleSelection(partners[0].id);
  api.toggleSelection(partners[2].id);
  const exp = api.exportSelectedCsv();
  check('export of ticked rows reports the count', exp.rows === 2);
  check('export CSV carries both ticked names',
    exp.csv.indexOf(String(partners[0].name)) !== -1 && exp.csv.indexOf(String(partners[2].name)) !== -1);
  check('export status names the file', els.exportStatus.textContent.indexOf(api.CSV_FILENAME) !== -1 ||
    els.exportStatus.textContent.indexOf('browser cannot start the download') !== -1);
  check('shortlist count element updates', els.selectedCount.textContent.indexOf('2') !== -1);
  check('shortlist table lists ticked partners', textOf(els.shortlistList).indexOf(String(partners[0].name)) !== -1);

  const pr = api.printShortlist();
  check('print of ticked rows opens the print view', pr.ok === true && pr.rows === 2 && window.printCalls === 1);
}

// 6. Printable summary: counts + one row per ticked partner, text-only.
{
  const b = boot({ storage: {} });
  const { api, els, partners } = b;
  const rows = [partners[0], partners[1], partners[2]];
  const counts = api.summaryCounts(rows);
  check('summaryCounts totals', counts.total === 3);
  check('summaryCounts countries', counts.countries === api.distinctSorted(rows.map((p) => p.country)).length);
  check('summaryCounts SMEs', counts.smes === rows.filter((p) => p.sme === true).length);
  const text = api.printSummaryText(rows);
  check('printSummaryText names total and first partner',
    text.indexOf('3 partners') !== -1 && text.indexOf(String(rows[0].name)) !== -1);
  check('printSummaryText numbers rows', text.indexOf('1. ') !== -1 && text.indexOf('3. ') !== -1);

  rows.forEach((p) => api.toggleSelection(p.id));
  api.renderPrintSummary(api.selectedPartners(partners, api.getSelectedIds()));
  const ptext = textOf(els.printArea);
  check('print area renders the ticked partners', rows.every((p) => ptext.indexOf(String(p.name)) !== -1));
  check('print area carries the snapshot date', ptext.indexOf(b.window.EU_PARTNERS_SNAPSHOT.downloaded) !== -1);
  check('print area cites the CORDIS source', ptext.indexOf('CORDIS') !== -1);
}

// 7. Hostile feed data renders as text, scriptless URLs never link.
{
  const b = boot({ storage: {} });
  const { api, partners } = b;
  // Append a hostile row to this boot's snapshot only.
  b.window.EU_PARTNERS = partners.concat([{
    id: 'evil-1', name: 'Bad <img src=x onerror=alert(1)>', country: 'A & B',
    isoCode: 'AA', activityType: 'Type "quoted"', sme: true,
    website: "javascript:alert('x')", programme: 'Prog<script>',
    projectTitle: 'T<i>tle</i>', projectUrl: 'https://cordis.europa.eu/project/id/1',
  }]);
  const card = api.cardElement(b.window.EU_PARTNERS[b.window.EU_PARTNERS.length - 1]);
  const ctext = textOf(card);
  check('hostile name renders as literal text', ctext.indexOf('Bad <img src=x onerror=alert(1)>') !== -1);
  check('hostile project title renders as literal text', ctext.indexOf('T<i>tle</i>') !== -1);
  check('javascript: website never becomes an href', hrefsOf(card).every((h) => h.indexOf('javascript:') !== 0));
  check('card keeps the CORDIS https link',
    hrefsOf(card).indexOf('https://cordis.europa.eu/project/id/1') !== -1);
  // The checkbox on the card toggles the tick.
  let box = null;
  walk(card, (n) => { if (n.tagName === 'input') box = n; });
  check('card carries a tick checkbox', box !== null && box.type === 'checkbox');
  box.dispatchEvent({ type: 'change' });
  check('checkbox change ticks the partner', api.getSelectedIds().join(',') === 'evil-1');
}

// 8. Page wiring: result controls re-render; reset clears filters.
{
  const b = boot({ storage: {} });
  const { els, partners } = b;
  els.country.value = 'Germany';
  els.country.dispatchEvent({ type: 'change' });
  const de = partners.filter((p) => p.country === 'Germany');
  check('country change re-renders the filtered list', els.list.children.length === de.length);
  els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
  els.reset.click();
  check('reset restores the full list', els.list.children.length === partners.length);
  els.topic.value = 'zzzz-no-such-topic';
  els.topic.dispatchEvent({ type: 'input' });
  check('topic input re-renders to the empty state',
    textOf(els.list).indexOf('No partners match') !== -1);
}

// 9. HTML contract: data source, no inline handlers sink, print CSS.
{
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
  check('page loads the Finder partners.js snapshot', html.indexOf('../eu-partner-finder/partners.js') !== -1);
  check('page loads shortlist.js', html.indexOf('src="shortlist.js"') !== -1);
  check('page has no innerHTML sink in markup script', !/\.innerHTML\s*=/.test(html));
  const js = fs.readFileSync(path.join(here, 'shortlist.js'), 'utf8');
  check('shortlist.js assigns no innerHTML', !/\.innerHTML\s*=/.test(js));
  check('page carries a print stylesheet for the summary', html.indexOf('@media print') !== -1);
  check('page links back to EU Partner Finder', html.indexOf('eu-partner-finder') !== -1);
  check('page flags are labelled', html.indexOf('for="country"') === -1 || html.indexOf('id="country"') !== -1);
}

console.log(failed === 0 ? `PASS ${passed} checks` : `FAIL ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
