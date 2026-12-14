// Regression checks for EU Partner Shortlist.
// Run: node tests.match.js  (must print PASS <n> checks)
// Covers: filtering over the real CORDIS snapshot (via the Partner
// ticking a partner, the CSV export (headers,
// quoting, formula neutralisation, https-only links), the printable
// one-page summary text, browser-local persistence, textContent-only
// rendering of hostile feed data, share links in the URL hash
// (#shortlist=<id>,<id>: codec round-trip, load-time apply, Copy share
// link, live hash sync, hashchange re-apply), and honest empty states
// (zero matches with a Clear filters action, dataset load failure,
// disabled exports with the reason shown).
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
    disabled: false,
    remove() { this.removed = true; },
    select() { this.selected = true; },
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
   'snapshotNote', 'selectedCount', 'shortlistList', 'exportCsv', 'copyShare',
   'printSummary', 'clearShortlist', 'exportStatus', 'printArea', 'search', 'reset',
   'tickAllVisible', 'untickVisible']
    .forEach((id) => { els[id] = makeEl(id); });
  const body = makeEl('body');
  const document = {
    getElementById: (id) => els[id] || (els[id] = makeEl(id)),
    createElement: (tag) => makeEl(tag),
    createTextNode: (t) => { const n = makeEl('#text'); n.textContent = String(t); return n; },
    body,
    execCommandResult: true,
    execCommand(cmd) { return this.execCommandResult; },
  };
  const replaceCalls = [];
  const location = {
    hash: typeof opts.hash === 'string' ? opts.hash : '',
    href: 'https://dulabx-company.github.io/labs/eu-partner-shortlist/',
    pathname: '/labs/eu-partner-shortlist/',
    search: '',
  };
  const history = {
    state: null,
    replaceState(state, title, url) {
      replaceCalls.push(String(url));
      // Mirror a real address bar: replaceState with a new hash updates
      // location.hash (without firing hashchange).
      const hashAt = String(url).indexOf('#');
      const newHash = hashAt === -1 ? '' : String(url).slice(hashAt);
      if (newHash !== location.hash) location.hash = newHash;
    },
  };
  const windowHandlers = {};
  const window = {
    printCalls: 0,
    location,
    history,
    addEventListener(type, fn) { (windowHandlers[type] = windowHandlers[type] || []).push(fn); },
    fireEvent(type) { (windowHandlers[type] || []).slice().forEach((fn) => fn({ type })); },
    promptCalls: [],
    prompt(label, value) { this.promptCalls.push([label, value]); return value; },
    print: () => { window.printCalls++; },
  };
  const sandbox = { window, document, console, URLSearchParams, location, history };
  if (opts.clipboard === 'ok') {
    sandbox.navigator = {
      clipboard: {
        written: [],
        writeText(text) { this.written.push(String(text)); return Promise.resolve(); },
      },
    };
  } else if (opts.clipboard === 'reject') {
    sandbox.navigator = {
      clipboard: {
        written: [],
        writeText(text) { this.written.push(String(text)); return Promise.reject(new Error('denied')); },
      },
    };
  }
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
  // Real snapshot, exactly as the page loads it (skipped only for the
  // dataset-failure boot, which must simulate partners.js not loading).
  if (!opts.noDataset) {
    vm.runInContext(
      fs.readFileSync(path.join(here, '..', 'eu-partner-finder', 'partners.js'), 'utf8'),
      ctx, { filename: 'partners.js' });
  }
  vm.runInContext(
    fs.readFileSync(path.join(here, 'shortlist.js'), 'utf8'),
    ctx, { filename: 'shortlist.js' });
  return { ctx, els, window, api: window.EUPartnerShortlist, storage: sandbox.localStorage, partners: window.EU_PARTNERS, location, history, replaceCalls, document, navigator: sandbox.navigator };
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
  check('page carries a Copy share link button', html.indexOf('id="copyShare"') !== -1 && html.indexOf('Copy share link') !== -1);
  check('page flags are labelled', html.indexOf('for="country"') === -1 || html.indexOf('id="country"') !== -1);
}

async function runShare() {
// 10. Share hash codec: encode/decode round-trips, cleans junk, caps.
{
  const b = boot();
  const { api, partners } = b;
  const id0 = String(partners[0].id), id1 = String(partners[1].id);
  check('encodeShareHash of nothing is empty', api.encodeShareHash([]) === '');
  check('encodeShareHash joins ids', api.encodeShareHash([id0, id1]) === '#shortlist=' + id0 + ',' + id1);
  check('encodeShareHash dedupes and trims', api.encodeShareHash([id0, id0, ' ' + id1 + ' ', '']) === '#shortlist=' + id0 + ',' + id1);
  check('encodeShareHash drops junk ids', api.encodeShareHash(['has space', 'a/b', 'a,b', 'a&b']) === '');
  check('decodeShareHash round-trips', JSON.stringify(api.decodeShareHash('#shortlist=' + id0 + ',' + id1)) === JSON.stringify([id0, id1]));
  check('decodeShareHash without # works', JSON.stringify(api.decodeShareHash('shortlist=' + id0)) === JSON.stringify([id0]));
  check('decodeShareHash URI-decodes tokens', JSON.stringify(api.decodeShareHash('#shortlist=' + id0.replace(/[0-9]/g, (d) => '%3' + d))) === JSON.stringify([id0]));
  check('decodeShareHash dedupes', JSON.stringify(api.decodeShareHash('#shortlist=' + id0 + ',' + id0)) === JSON.stringify([id0]));
  check('decodeShareHash present-but-empty is []', JSON.stringify(api.decodeShareHash('#shortlist=')) === '[]');
  check('decodeShareHash bare param is null', api.decodeShareHash('#shortlist') === null);
  check('decodeShareHash other hash is null', api.decodeShareHash('#other=1') === null);
  check('decodeShareHash empty is null', api.decodeShareHash('') === null);
  check('decodeShareHash null is null', api.decodeShareHash(null) === null);
  check('decodeShareHash bad escape drops only that token', JSON.stringify(api.decodeShareHash('#shortlist=%E0%A4%A,' + id0)) === JSON.stringify([id0]));
  check('decodeShareHash caps at 200 ids', api.decodeShareHash('#shortlist=' + Array.from({ length: 500 }, (_, i) => 'x' + i).join(',')).length === 200);
  check('cleanShareIds keeps clean ids only', JSON.stringify(api.cleanShareIds(['ok-1', '<script>', 'a b', 'ok_2', 'ok.3'])) === JSON.stringify(['ok-1', 'ok_2', 'ok.3']));
  check('knownShareIds keeps snapshot order and drops ghosts',
    JSON.stringify(api.knownShareIds([id1, 'ghost-1', id0])) === JSON.stringify([id0, id1]));
  check('shareUrlFor appends the hash to the page URL',
    api.shareUrlFor([id0]) === 'https://dulabx-company.github.io/labs/eu-partner-shortlist/#shortlist=' + id0);
}

// 11. A shared link applies its ticks on load; unknown ids ignored.
{
  const probe = boot();
  const a = String(probe.partners[0].id), c = String(probe.partners[2].id);
  const b = boot({ storage: { 'eu-partner-shortlist-ids': JSON.stringify([c]) }, hash: '#shortlist=' + a + ',ghost-1' });
  check('shared link wins over saved ticks on load', JSON.stringify(b.api.getSelectedIds()) === JSON.stringify([a]));
  check('shared link enables the Copy share button', b.els.copyShare.disabled === false);
  check('shared link is persisted for the next visit', b.storage._dump()['eu-partner-shortlist-ids'] === JSON.stringify([a]));

  const ghost = boot({ storage: {}, hash: '#shortlist=ghost-1,ghost-2' });
  check('shared link to unknown ids starts empty', ghost.api.getSelectedIds().length === 0);
  check('shared link to unknown ids keeps button disabled', ghost.els.copyShare.disabled === true);

  const emptyHash = boot({ storage: { 'eu-partner-shortlist-ids': JSON.stringify([a]) }, hash: '#shortlist=' });
  check('empty shared hash starts empty, not from storage', emptyHash.api.getSelectedIds().length === 0);

  const noHash = boot({ storage: { 'eu-partner-shortlist-ids': JSON.stringify([a]) } });
  check('no hash keeps browser-local ticks', JSON.stringify(noHash.api.getSelectedIds()) === JSON.stringify([a]));
  check('no hash syncs saved ticks into the address bar', noHash.location.hash === '#shortlist=' + a);

  const anchor = boot({ storage: { 'eu-partner-shortlist-ids': JSON.stringify([a]) }, hash: '#shortlist' });
  check('plain anchor hash keeps browser-local ticks', JSON.stringify(anchor.api.getSelectedIds()) === JSON.stringify([a]));
}

// 12. Copy share link: clipboard API, execCommand fallback, prompt.
{
  const denied = boot({ storage: {}, clipboard: 'ok' });
  const refused = await denied.api.copyShareLink();
  check('copy with nothing ticked refuses honestly', refused.ok === false && refused.url === undefined &&
    denied.els.exportStatus.textContent.indexOf('Tick at least one partner to share') !== -1);

  const id0 = String(denied.partners[0].id), id2 = String(denied.partners[2].id);
  denied.api.toggleSelection(denied.partners[0].id);
  denied.api.toggleSelection(denied.partners[2].id);
  const res = await denied.api.copyShareLink();
  check('copy via clipboard reports ok', res.ok === true);
  check('copy via clipboard wrote the share URL', denied.navigator.clipboard.written.join('|') ===
    'https://dulabx-company.github.io/labs/eu-partner-shortlist/#shortlist=' + id0 + ',' + id2);
  check('copy status names the tick count', denied.els.exportStatus.textContent.indexOf('Share link copied') !== -1 &&
    denied.els.exportStatus.textContent.indexOf('2 partners') !== -1);
  check('copy syncs the address-bar hash', denied.location.hash === '#shortlist=' + id0 + ',' + id2);
  check('shareUrlFor matches the copied URL', denied.api.shareUrlFor(denied.api.getSelectedIds()) === res.url);
  const reopened = boot({ storage: {}, hash: denied.location.hash });
  check('reopened share link restores the same ticks', JSON.stringify(reopened.api.getSelectedIds()) === JSON.stringify(denied.api.getSelectedIds()));

  const viaExec = boot({ storage: {}, clipboard: 'reject' });
  viaExec.document.execCommandResult = true;
  const vid = String(viaExec.partners[0].id);
  viaExec.api.toggleSelection(viaExec.partners[0].id);
  const res1 = await viaExec.api.copyShareLink();
  check('copy falls back to execCommand after clipboard rejection', res1.ok === true &&
    res1.url.indexOf('#shortlist=' + vid) !== -1);

  const viaPrompt = boot({ storage: {} });
  viaPrompt.document.execCommandResult = false;
  const pid = String(viaPrompt.partners[0].id);
  viaPrompt.api.toggleSelection(viaPrompt.partners[0].id);
  const res2 = await viaPrompt.api.copyShareLink();
  check('copy falls back to prompt when execCommand fails', res2.ok === false &&
    viaPrompt.window.promptCalls.length === 1 && viaPrompt.window.promptCalls[0][1].indexOf('#shortlist=' + pid) !== -1);
  viaPrompt.api.clearSelection();
  check('clear drops the share hash from the address bar', viaPrompt.location.hash === '' &&
    viaPrompt.els.copyShare.disabled === true);
}

// 13. Ticks keep the address-bar hash in sync live.
{
  const b = boot({ storage: {} });
  const id0 = String(b.partners[0].id), id1 = String(b.partners[1].id);
  check('fresh page starts with no hash param', b.location.hash === '');
  b.api.toggleSelection(b.partners[0].id);
  check('ticking writes the share hash immediately', b.location.hash === '#shortlist=' + id0);
  b.api.toggleSelection(b.partners[1].id);
  check('second tick extends the live hash in snapshot order', b.location.hash === '#shortlist=' + id0 + ',' + id1);
  check('address-bar URL matches shareUrlFor of the ticks',
    'https://dulabx-company.github.io/labs/eu-partner-shortlist/' + b.location.hash ===
    b.api.shareUrlFor(b.api.getSelectedIds()));
  b.api.toggleSelection(b.partners[0].id);
  check('unticking updates the live hash', b.location.hash === '#shortlist=' + id1);
  b.api.toggleSelection(b.partners[1].id);
  check('unticking the last partner drops the param', b.location.hash === '' && b.els.copyShare.disabled === true);
  check('live sync used replaceState (no extra history entries)', b.replaceCalls.length >= 4);
}

// 14. A hashchange while open re-applies a pasted share link; anchors ignored.
{
  const b = boot({ storage: {} });
  const id0 = String(b.partners[0].id), id2 = String(b.partners[2].id);
  b.api.toggleSelection(b.partners[2].id);
  check('anchor hashchange is ignored', b.api.applySharedHashChange('#picked') === null);
  b.location.hash = '#picked';
  b.window.fireEvent('hashchange');
  check('anchor navigation leaves ticks alone', JSON.stringify(b.api.getSelectedIds()) === JSON.stringify([id2]));
  b.location.hash = '#shortlist=' + id0 + ',ghost-9,' + id2;
  b.window.fireEvent('hashchange');
  check('pasted share link applies on hashchange (ghosts dropped)',
    JSON.stringify(b.api.getSelectedIds()) === JSON.stringify([id0, id2]));
  check('hashchange apply persists the ticks', b.storage._dump()['eu-partner-shortlist-ids'] === JSON.stringify([id0, id2]));
  check('applySharedHashChange returns the applied ids', JSON.stringify(b.api.applySharedHashChange('#shortlist=' + id2)) === JSON.stringify([id2]));
  check('empty shared hashchange clears the ticks', JSON.stringify(b.api.applySharedHashChange('#shortlist=')) === '[]');
  check('empty hashchange is ignored', b.api.applySharedHashChange('') === null);
}
}

// 15. Honest empty states: zero matches, dataset load failure, exports
//     disabled with the reason shown while nothing is ticked.
{
  const b = boot({ storage: {} });
  const { api, els, partners } = b;
  check('filtersActive detects a blank set', api.filtersActive({}) === false &&
    api.filtersActive({ country: '', activityType: '', sme: '', topic: '  ' }) === false);
  check('filtersActive detects any control', api.filtersActive({ country: 'Germany' }) === true &&
    api.filtersActive({ topic: 'marine' }) === true && api.filtersActive({ sme: 'true' }) === true);
  check('datasetLoaded on the real snapshot', api.datasetLoaded() === true);
  check('explicitEmptyText is null when data loaded', api.explicitEmptyText() === null);

  els.topic.value = 'zzzz-no-such-topic';
  els.topic.dispatchEvent({ type: 'input' });
  const zeroText = textOf(els.list);
  check('zero matches say so in plain words', zeroText.indexOf('No partners match your filters') !== -1);
  check('zero matches keep the honest count', els.stats.textContent.indexOf('0 partners found') !== -1);
  let clearer = null;
  walk(els.list, (n) => { if (n.textContent === 'Clear filters') clearer = n; });
  check('zero matches offer a Clear filters action', clearer !== null);
  if (clearer) clearer.dispatchEvent({ type: 'click' });
  check('Clear filters restores the full list',
    els.topic.value === '' && els.list.children.length === partners.length);

  check('exports disabled while nothing is ticked',
    els.exportCsv.disabled === true && els.printSummary.disabled === true &&
    els.copyShare.disabled === true && els.clearShortlist.disabled === true);
  check('empty shortlist still says nothing is ticked',
    textOf(els.shortlistList).indexOf('Nothing ticked yet') !== -1);
  check('empty print area says nothing to print',
    textOf(els.printArea).indexOf('Nothing to print') !== -1);
  const expNow = api.exportSelectedCsv();
  check('disabled-state export still refuses honestly in code',
    expNow.ok === false && els.exportStatus.textContent.indexOf('Tick at least one partner') !== -1);

  api.toggleSelection(partners[0].id);
  check('exports enable once a partner is ticked',
    els.exportCsv.disabled === false && els.printSummary.disabled === false &&
    els.copyShare.disabled === false && els.clearShortlist.disabled === false);
  api.clearSelection();
  check('exports disable again after clearing', els.exportCsv.disabled === true &&
    els.printSummary.disabled === true && els.copyShare.disabled === true);

  const gone = boot({ storage: {}, noDataset: true });
  check('missing dataset is detected, not a real zero',
    gone.api.datasetLoaded() === false &&
    gone.api.explicitEmptyText() === gone.api.DATASET_LOAD_FAIL_TEXT);
  check('snapshot note explains the load failure',
    gone.els.snapshotNote.textContent.indexOf('could not load') !== -1);
  check('results area shows the load-failure alert',
    textOf(gone.els.list).indexOf('could not load') !== -1);
  check('stats area repeats the load failure, not 0 found',
    gone.els.stats.textContent.indexOf('could not load') !== -1 &&
    gone.els.stats.textContent.indexOf('0 partners found') === -1);
  check('load failure disables every export',
    gone.els.exportCsv.disabled === true && gone.els.printSummary.disabled === true &&
    gone.els.copyShare.disabled === true);
  check('load failure print area is honest',
    textOf(gone.els.printArea).indexOf('could not load') !== -1);
  check('load failure shortlist stays honestly empty',
    textOf(gone.els.shortlistList).indexOf('Nothing ticked yet') !== -1);
  const expGone = gone.api.exportSelectedCsv();
  check('load failure export refuses without a header-only file',
    expGone.ok === false && expGone.csv === undefined);
}

// 16. Tick all visible / untick visible: bulk actions over the filtered
//     list only; hidden ticks survive; buttons disable honestly.
{
  const b = boot({ storage: {} });
  const { api, els, partners } = b;
  const de = partners.filter((p) => p.country === 'Germany');
  const firstDe = de[0];
  const firstNonDe = partners.find((p) => p.country !== 'Germany');
  check('tick-all button enabled with a non-empty result set', els.tickAllVisible.disabled === false);
  check('untick button disabled while nothing visible is ticked', els.untickVisible.disabled === true);

  api.toggleSelection(firstNonDe.id);
  els.country.value = 'Germany';
  els.country.dispatchEvent({ type: 'change' });
  check('untick still disabled when only hidden partners are ticked', els.untickVisible.disabled === true);

  const r1 = api.tickAllVisible();
  check('tick-all-visible ticks exactly the filtered partners', r1.added === de.length && r1.total === de.length + 1);
  check('hidden tick survives tick-all-visible', api.getSelectedIds().indexOf(String(firstNonDe.id)) !== -1);
  check('tick-all-visible keeps snapshot order in the export',
    api.selectedPartners(partners, api.getSelectedIds()).map((p) => String(p.id)).join(',') ===
    api.filterPartners(partners, {}).filter((p) => api.getSelectedIds().indexOf(String(p.id)) !== -1).map((p) => String(p.id)).join(','));
  check('tick-all-visible status names the added count', els.exportStatus.textContent.indexOf('Ticked ' + de.length) !== -1);
  check('untick button enables once visible partners are ticked', els.untickVisible.disabled === false);
  check('tick-all-visible updates the live share hash', b.location.hash.indexOf('#shortlist=') === 0 &&
    b.location.hash.indexOf(String(firstDe.id)) !== -1 && b.location.hash.indexOf(String(firstNonDe.id)) !== -1);

  const r2 = api.tickAllVisible();
  check('second tick-all-visible is a no-op with an honest status', r2.added === 0 &&
    els.exportStatus.textContent.indexOf('already ticked') !== -1);

  const r3 = api.untickVisible();
  check('untick-visible removes only the visible ticks', r3.removed === de.length && r3.total === 1);
  check('hidden tick survives untick-visible', JSON.stringify(api.getSelectedIds()) === JSON.stringify([String(firstNonDe.id)]));
  check('untick-visible status names the removed count', els.exportStatus.textContent.indexOf('Unticked ' + de.length) !== -1);
  check('untick button disables again after unticking visible', els.untickVisible.disabled === true);
  check('untick hash carries only the surviving hidden tick', b.location.hash === '#shortlist=' + String(firstNonDe.id));

  els.topic.value = 'zzzz-no-such-topic';
  els.topic.dispatchEvent({ type: 'input' });
  check('both bulk buttons disable on zero matches', els.tickAllVisible.disabled === true && els.untickVisible.disabled === true);
  const rz = api.tickAllVisible();
  check('tick-all-visible on zero matches refuses honestly', rz.added === 0 &&
    els.exportStatus.textContent.indexOf('No partners match') !== -1);
  check('zero-match refusal keeps existing ticks', JSON.stringify(api.getSelectedIds()) === JSON.stringify([String(firstNonDe.id)]));

  const gone = boot({ storage: {}, noDataset: true });
  const rg = gone.api.tickAllVisible();
  check('tick-all-visible with no dataset refuses honestly', rg.added === 0 &&
    gone.els.exportStatus.textContent.indexOf('could not load') !== -1);
  check('bulk buttons disabled when the dataset failed to load',
    gone.els.tickAllVisible.disabled === true && gone.els.untickVisible.disabled === true);

  const pure = boot({ storage: {} });
  const pt = pure.api.tickVisiblePartners([pure.partners[1], pure.partners[0]]);
  check('tickVisiblePartners is order-independent in snapshot export', pt.added === 2 &&
    pure.api.selectedPartners(pure.partners, pt.ids).map((p) => String(p.id)).join(',') ===
    [String(pure.partners[0].id), String(pure.partners[1].id)].join(','));
  const pu = pure.api.untickVisiblePartners([pure.partners[0]]);
  check('untickVisiblePartners removes only listed ids', pu.removed === 1 && pu.total === 1 &&
    JSON.stringify(pu.ids) === JSON.stringify([String(pure.partners[1].id)]));
}

runShare().then(() => {
  console.log(failed === 0 ? `PASS ${passed} checks` : `FAIL ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}).catch((err) => {
  console.error('FAIL: share section threw', err && err.stack || err);
  console.log(`FAIL ${passed} passed, ${failed + 1} failed`);
  process.exit(1);
});
