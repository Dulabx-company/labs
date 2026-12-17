// Regression guards for the topic filter, the XSS escaping and the copy-names action.
// Run: node tests.match.js  (must print PASS <n> checks)
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(__dirname + '/partners.js', 'utf8');
const ctx = vm.createContext({ window: {} });
vm.runInContext(code, ctx);
const partners = ctx.window.EU_PARTNERS;

let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; } else { failed++; console.error('FAIL:', name); }
}

// 1. Every row carries the fields the topic filter searches.
check('all rows have programme', partners.every(p => typeof p.programme === 'string' && p.programme.length > 0));
check('all rows have projectTitle', partners.every(p => typeof p.projectTitle === 'string' && p.projectTitle.length > 0));
check('every row links to its CORDIS project page', partners.every(p => /^https:\/\/cordis\.europa\.eu\/project\/id\/\d+$/.test(p.projectUrl)));
check('no duplicate organisation ids', new Set(partners.map(p => p.id)).size === partners.length);

// 2. Topic search: same predicate as index.html matches(), plus name/country fallback.
function matches(p, c, a, s, t) {
  if (c && p.country !== c) return false;
  if (a && p.activityType !== a) return false;
  if (s && String(p.sme) !== s) return false;
  if (t) {
    t = t.toLowerCase();
    const hay = [p.name, p.programme, p.projectTitle, p.activityType, p.country, p.website || ''].join(' ').toLowerCase();
    if (!hay.includes(t)) return false;
  }
  return true;
}

const topic = q => partners.filter(p => matches(p, '', '', '', q));

// 2b. Country coverage (t_mocca_killua_eupartner_live_1796917001): every
//     country the picker offers must return >= 1 partner on its own. The
//     picker is built from the data, so this guards the committed dataset
//     against a country silently dropping to zero.
const pickerCountries = [...new Set(partners.map(p => p.country).filter(Boolean))].sort();
check('data covers at least 40 countries', pickerCountries.length >= 40);
pickerCountries.forEach(c => {
  check(`country "${c}" returns >=1 partner`, partners.filter(p => matches(p, c, '', '', '')).length > 0);
});
check('every country has an SME and a non-SME partner',
  pickerCountries.every(c => partners.some(p => p.country === c && p.sme === true) &&
                              partners.some(p => p.country === c && p.sme === false)));
const pickerTypes = [...new Set(partners.map(p => p.activityType).filter(Boolean))].sort();
pickerTypes.forEach(t => {
  check(`activity type "${t.slice(0, 30)}" returns >=1 partner`, partners.filter(p => matches(p, '', t, '', '')).length > 0);
});

check('topic "marine" finds partners', topic('marine').length > 0);
check('topic "bioeconomy" finds partners (it is in the project title)', topic('bioeconomy').length > 0);
check('topic "horizon europe" finds partners', topic('horizon europe').length > 0);
check('"horizon 2020" topic returns zero results for this Horizon Europe snapshot', topic('horizon 2020').length === 0);
check('topic search is case-insensitive', topic('MARINE').length === topic('marine').length);
check('an unknown topic returns zero results, not everything', topic('zzzz-no-such-topic').length === 0);
check('"research organisations" matches the activity type', topic('research organisations').length > 0);
check('country France + SME filter works', partners.filter(p => matches(p, 'France', '', 'true', '')).length ===
  partners.filter(p => p.country === 'France' && p.sme === true).length);
check('no filter returns every partner', partners.filter(p => matches(p, '', '', '', '')).length === partners.length);
check('country filter alone subsets the data', partners.filter(p => matches(p, 'Germany', '', '', '')).length > 0 &&
  partners.filter(p => matches(p, 'Germany', '', '', '')).length < partners.length);
check('combined country + activity type is a subset of country alone',
  partners.filter(p => matches(p, 'Germany', 'Research Organisations', '', '')).length <=
  partners.filter(p => matches(p, 'Germany', '', '', '')).length);

// 3. The dead-filter regression this card exists for: a previously-broken filter
//    (topic only searched programme/projectTitle/activityType, which were empty)
//    would have returned 0 for every keyword.
const oldPredicate = (p, t) => p.programme.toLowerCase().includes(t) || p.projectTitle.toLowerCase().includes(t) || p.activityType.toLowerCase().includes(t);
check('data fill removed the dead-topic-filter cause', !partners.every(p => !oldPredicate(p, 'marine')));
check('fixed predicate finds what the old one found, and more',
  topic('marine').length >= partners.filter(p => oldPredicate(p, 'marine')).length);

// 4. DOM rendering: pull the real functions out of the page instead of
//    re-implementing them, so a regression in the page fails here. Feed data
//    is rendered with textContent only (no innerHTML sink), and only an
//    absolute https:// URL without embedded credentials becomes a link.
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const inline = html.match(/<script>\n([\s\S]*?)<\/script>/);
check('index.html has an inline script', !!inline);
if (inline) {
  check('index.html assigns no innerHTML', !/\.innerHTML\s*=/.test(inline[1]));
  // A DOM stub: only what the inline script touches.
  function makeEl() {
    return { value: '', textContent: '', hidden: false, className: '', href: '', target: '', rel: '', children: [],
      handlers: {},
      appendChild(c) { this.children.push(c); },
      append(...cs) { cs.forEach(c => this.children.push(c)); },
      setAttribute() {},
      style: {},
      addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); },
      dispatchEvent(ev) { (this.handlers[ev.type] || []).forEach(fn => fn(ev)); } };
  }
  const els = {};
  const ids = ['country', 'activityType', 'smeFilter', 'topic', 'stats', 'list', 'results', 'copyStatus', 'search', 'reset', 'copy', 'detail', 'snapshotNote', 'countryLanding', 'countryLinks', 'copy-link', 'print-summary', 'shareNote', 'printArea', 'tickAllVisible', 'untickVisible', 'selectedCount', 'shortlistList', 'printShortlist', 'clearShortlist', 'shortlistStatus'];
  ids.forEach(id => { els[id] = makeEl(); });
  const windowHandlers = {};
  const sandboxWindow = { EU_PARTNERS: partners,
    addEventListener(type, fn) { (windowHandlers[type] = windowHandlers[type] || []).push(fn); },
    fireEvent(type) { (windowHandlers[type] || []).slice().forEach((fn) => fn({ type })); } };
  const document = { getElementById: id => els[id] || (els[id] = makeEl()),
    createElement: () => makeEl(),
    createTextNode: (txt) => { const n = makeEl(); n.textContent = String(txt); return n; },
    execCommand: () => false,
    body: { appendChild() {}, removeChild() {} } };
  // URLSearchParams is a Web global, not a JS built-in, so the vm context needs it injected.
  const sandbox = { window: sandboxWindow, document, navigator: {}, console,
    URLSearchParams,
    localStorage: { _m: {}, getItem(k) { return k in this._m ? this._m[k] : null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } },
    location: { pathname: '/', search: '', hash: '', origin: 'https://dulabx-company.github.io', href: '/' },
    history: { calls: [], replaceState(_s, _t, url) { this.calls.push(url); } } };
  const vmCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(__dirname + '/partners.js', 'utf8'), vmCtx);
  vm.runInContext(inline[1], vmCtx);

  const evil = { id: 'x1', name: 'Bad <img src=x onerror=alert(1)>', country: 'A & B', isoCode: 'AA',
    activityType: 'Type "quoted"', sme: true, website: "javascript:alert('x')",
    programme: 'Prog<script>', projectTitle: 'T<i>tle</i>', projectUrl: 'https://cordis.europa.eu/project/id/1' };

  // cardElement and safeUrl are declared in the inline script's scope; re-run
  // it in a sandbox that exposes them by wrapping the source in an export.
  const exported = vm.runInContext(
    '(function(){' + inline[1] + '; return {cardElement: cardElement, safeUrl: safeUrl, render: render, copyNames: copyNames, copyLink: copyLink, shareUrl: shareUrl, renderPrintSummary: renderPrintSummary, readUrlFilters: readUrlFilters, syncUrl: syncUrl, projectIdOf: projectIdOf, projectPartners: projectPartners, partnersByOrg: partnersByOrg, renderDetail: renderDetail, requestedDetail: requestedDetail, snapshotNoteText: snapshotNoteText, countryLink: countryLink, resolveCountry: resolveCountry, partnersByCountry: partnersByCountry, renderCountryLanding: renderCountryLanding, renderCountryLinks: renderCountryLinks, SHORTLIST_KEY: SHORTLIST_KEY, loadSelection: loadSelection, toggleSelection: toggleSelection, tickAllVisible: tickAllVisible, untickVisible: untickVisible, clearShortlistSelection: clearShortlistSelection, renderShortlist: renderShortlist, renderShortlistPrint: renderShortlistPrint, printShortlist: printShortlist, getSelectedIds: function(){ return selectedIds.slice(); }};})()',
    vmCtx);
  check('cardElement is exposed by the page script', typeof exported.cardElement === 'function');

  function textOf(node) {
    if (!node) return '';
    if (node.children && node.children.length) return node.children.map(textOf).join('');
    return node.textContent || '';
  }
  function hrefsOf(node, out) {
    out = out || [];
    if (!node) return out;
    if (node.href) out.push(node.href);
    (node.children || []).forEach(c => hrefsOf(c, out));
    return out;
  }

  const card = exported.cardElement(evil);
  check('hostile name renders as literal text', textOf(card).indexOf('Bad <img src=x onerror=alert(1)>') !== -1);
  check('hostile project title renders as literal text', textOf(card).indexOf('T<i>tle</i>') !== -1);
  check('cardHtml keeps the CORDIS link path', hrefsOf(card).indexOf('https://cordis.europa.eu/project/id/1') !== -1);
  check('javascript: website never becomes an href', hrefsOf(card).every(h => h.indexOf('javascript:') !== 0));
  check('javascript: website renders as text, not a link',
    textOf(card).indexOf("javascript:alert('x')") !== -1);

  // 4b. Hardening (t_25618d70): https-only, no empty/whitespace hrefs, no
  //     embedded credentials. A quote or space in the data never reaches an
  //     href attribute, because rejected values render as text nodes.
  const breakout = 'https://x.org/" onclick="alert(1)';
  const breakoutCard = exported.cardElement(Object.assign({}, evil, { website: breakout, projectUrl: 'https://cordis.europa.eu/project/id/1' }));
  check('a quote-bearing website URL is rejected by safeUrl', exported.safeUrl(breakout) === null);
  check('no href contains an onclick breakout', hrefsOf(breakoutCard).every(h => h.indexOf('onclick') === -1));
  check('quote-bearing website renders as text', textOf(breakoutCard).indexOf(breakout) !== -1);
  check('protocol-relative website renders as text, not a link',
    exported.safeUrl('//evil.example/x') === null);
  check('scheme-less website renders as text, not a link',
    exported.safeUrl('evil.example/x') === null);
  check('relative-path website renders as text, not a link',
    exported.safeUrl('/some/path') === null);
  check('empty website stays text (no link)',
    exported.safeUrl('') === null);
  check('whitespace-only website stays text (no link)',
    exported.safeUrl('   ') === null);
  check('empty-authority https URL stays text (no link)',
    exported.safeUrl('https://') === null && exported.safeUrl('https:///path') === null);
  check('http website URL renders as text, not a link (https-only)',
    exported.safeUrl('http://example.org/x') === null);
  const httpCard = exported.cardElement(Object.assign({}, evil, { website: 'http://example.org/x' }));
  check('http website text is shown but never linked',
    hrefsOf(httpCard).indexOf('http://example.org/x') === -1 && textOf(httpCard).indexOf('http://example.org/x') !== -1);
  check('absolute https URL stays a link',
    exported.safeUrl('https://cordis.europa.eu/project/id/654008') === 'https://cordis.europa.eu/project/id/654008');
  check('userinfo-bearing URL renders as text, not a link',
    exported.safeUrl('https://***@evil.example/x') === null);
  check('credential-bearing URL renders as text, not a link',
    exported.safeUrl('https://user:pass@evil.example/x') === null);

// 5. Copy-names: the click handler copies the currently filtered names, not the whole set.
  //    copyNames() returns a promise, so the checks run on a microtask flush.
  const before = partners.filter(p => p.country === 'France').map(p => p.name);
  els.country.value = 'France';
  exported.render();
  let copied = null;
  sandbox.navigator = { clipboard: { writeText: t => { copied = t; return Promise.resolve(); } } };
  exported.copyNames();
  Promise.resolve().then(() => {
    check('copy handler copies the filtered names', copied !== null && copied === before.join('\n'));
    check('copy handler reports the count', els.copyStatus.textContent.indexOf(String(before.length)) !== -1);

    // with an impossible filter there is nothing to copy
    els.country.value = '';
    els.topic.value = 'zzzz-no-such-topic';
    exported.render();
    copied = null;
    return Promise.resolve(exported.copyNames());
  }).then(() => {
    check('copy handler reports nothing to copy on an empty result', copied === null &&
      els.copyStatus.textContent === 'Nothing to copy.');

    // 6. Shared search: filters live in the URL hash and are restored on
    //    reload; legacy query params stay readable as a fallback.
    const expectedQs = new URLSearchParams({
      country: 'Germany', type: 'Research Organisations', sme: 'true', topic: 'marine'
    }).toString();
    els.country.value = 'Germany';
    els.activityType.value = 'Research Organisations';
    els.smeFilter.value = 'true';
    els.topic.value = 'marine';
    sandbox.location.search = ''; sandbox.location.hash = '';
    exported.render();
    check('render() writes the active filters to the URL hash',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/#' + expectedQs);
    check('render() never writes filters to the query string',
      sandbox.history.calls[sandbox.history.calls.length - 1].indexOf('?') === -1);

    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = ''; sandbox.location.hash = '#' + expectedQs;
    exported.readUrlFilters();
    check('readUrlFilters restores a shared search from the hash',
      els.country.value === 'Germany' && els.activityType.value === 'Research Organisations' &&
      els.smeFilter.value === 'true' && els.topic.value === 'marine');

    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = '?' + expectedQs; sandbox.location.hash = '';
    exported.readUrlFilters();
    check('readUrlFilters still restores a legacy shared search from the query',
      els.country.value === 'Germany' && els.activityType.value === 'Research Organisations' &&
      els.smeFilter.value === 'true' && els.topic.value === 'marine');

    // hash wins per field over the query; a field absent from the hash falls back
    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = '?country=France&sme=true'; sandbox.location.hash = '#country=Germany';
    exported.readUrlFilters();
    check('hash country beats query country, absent fields fall back',
      els.country.value === 'Germany' && els.smeFilter.value === 'true');

    els.country.value = ''; sandbox.location.hash = '';
    sandbox.location.search = '?country=Atlantis';
    exported.readUrlFilters();
    check('readUrlFilters ignores a country that is not in the data', els.country.value === '');

    // 6b. Topic restore is clamped: control chars stripped, capped at 120 chars.
    els.topic.value = '';
    sandbox.location.search = ''; sandbox.location.hash = '#topic=' + encodeURIComponent('\u0001\u0007' + 'x'.repeat(500));
    exported.readUrlFilters();
    check('topic restore strips control chars and caps at 120 chars',
      els.topic.value.length === 120 && !/[\u0000-\u001f\u007f]/.test(els.topic.value) && els.topic.value === 'x'.repeat(120));
    els.topic.value = '';
    sandbox.location.hash = '#topic=' + encodeURIComponent('marine biology');
    exported.readUrlFilters();
    check('short clean topic restores unchanged', els.topic.value === 'marine biology');
    els.topic.value = '';
    sandbox.location.hash = ''; sandbox.location.search = '?country=France';
    exported.readUrlFilters();
    check('empty topic leaves the input empty', els.topic.value === '');

    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = ''; sandbox.location.hash = '';
    exported.render();
    check('clearing the filters clears the URL hash',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/');

    // 7. ISO country codes: ?country=DE (any case) resolves to the German
    //    partners; the full-name form written by this page keeps working.
    check('every partner row carries an ISO code', partners.every(p => /^[A-Z]{2}$/.test(p.isoCode)));
    els.country.value = '';
    sandbox.location.search = '?country=DE';
    exported.readUrlFilters();
    const deCount = partners.filter(p => p.country === 'Germany').length;
    check('ISO country param ?country=DE restores Germany', els.country.value === 'Germany');
    exported.render();
    check('an ISO-shared link reproduces the same result count',
      els.stats.textContent === deCount + ' partner' + (deCount !== 1 ? 's' : '') + ' found');
    els.country.value = '';
    sandbox.location.search = '?country=fr';
    exported.readUrlFilters();
    check('lowercase ISO param ?country=fr restores France', els.country.value === 'France');
    els.country.value = '';
    sandbox.location.search = '?country=Germany';
    exported.readUrlFilters();
    check('full-name country param still restores Germany', els.country.value === 'Germany');
    els.country.value = '';
    sandbox.location.search = '?country=XX';
    exported.readUrlFilters();
    check('an unknown ISO code is ignored', els.country.value === '');

    // 8. Changing a select updates the URL immediately, before Search.
    els.country.value = 'France';
    els.topic.value = '';
    (els.country.handlers.change || []).forEach(fn => fn());
    check('changing the country select writes the hash without Search',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/#' + new URLSearchParams({ country: 'France' }).toString());
    els.activityType.value = 'Research Organisations';
    els.country.value = 'Germany';
    (els.activityType.handlers.change || []).forEach(fn => fn());
    check('changing the type select writes the hash without Search',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/#' +
      new URLSearchParams({ country: 'Germany', type: 'Research Organisations' }).toString());
    // 9. ID relationships: known project/org ids resolve, unknown ids are
    //    empty ("404 empty"); a detail landing shows partners / projects.
    const byPid = {};
    partners.forEach(p => { const k = exported.projectIdOf(p); (byPid[k] = byPid[k] || []).push(p); });
    const knownPid = Object.keys(byPid).sort((a, b) => byPid[b].length - byPid[a].length)[0];
    check('projectIdOf extracts the CORDIS id from projectUrl',
      partners.every(p => exported.projectIdOf(p) !== null && /^\d+$/.test(exported.projectIdOf(p))));
    check('the busiest project in the snapshot returns its partners',
      exported.projectPartners(knownPid).length === byPid[knownPid].length && byPid[knownPid].length >= 1);
    check('a multi-partner project is in the snapshot (101288379)',
      byPid['101288379'] && byPid['101288379'].length >= 2 &&
      exported.projectPartners('101288379').length === byPid['101288379'].length);
    check('every project partner returned carries that project id',
      exported.projectPartners(knownPid).every(p => exported.projectIdOf(p) === knownPid));
    const knownOrg = partners[0];
    check('a known org id resolves its row(s)',
      exported.partnersByOrg(knownOrg.id).length >= 1 &&
      exported.partnersByOrg(knownOrg.id).every(p => p.id === knownOrg.id));
    check('unknown project id 404s empty', exported.projectPartners('000000000').length === 0);
    check('unknown org id 404s empty', exported.partnersByOrg('000000000').length === 0);
    check('non-numeric ids are rejected empty (no injection path)',
      exported.projectPartners('<script>alert(1)</script>').length === 0 &&
      exported.partnersByOrg('1 OR 1=1').length === 0);
    els.detail.children = [];
    els.detail.textContent = '';
    sandbox.location.search = '?project=' + knownPid;
    const d1 = exported.renderDetail();
    check('project landing returns the known project partners',
      d1.kind === 'project' && d1.key === knownPid && d1.count === byPid[knownPid].length);
    check('project landing renders an empty state for an unknown id',
      (() => { sandbox.location.search = '?project=000000000';
               const d = exported.renderDetail();
               return d.count === 0 && textOf(els.detail).indexOf('No partners found') !== -1; })());
    check('org landing for an unknown id is empty',
      (() => { sandbox.location.search = '?org=000000000';
               const d = exported.renderDetail();
               return d.count === 0 && textOf(els.detail).indexOf('No organisation found') !== -1; })());
    check('no detail param renders nothing',
      (() => { sandbox.location.search = ''; return exported.renderDetail() === null; })());
    sandbox.location.search = '?project=' + knownPid;
    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    exported.render();
    check('render() preserves ?project= in the URL',
      sandbox.history.calls[sandbox.history.calls.length - 1].indexOf('project=' + knownPid) !== -1);
    sandbox.location.search = '';
    els.detail.children = []; els.detail.textContent = '';
    // 10. Freshness note: the page shows the committed snapshot date so a
    //     searcher can tell how fresh the data is; the header date in
    //     partners.js must stay a real ISO date (never let the picker show 0,
    //     never claim a date the data does not carry).
    const headM = code.match(/Download snapshot:[ ]*([0-9]{4}-[0-9]{2}-[0-9]{2})/);
    check('partners.js header carries a snapshot date', !!headM);
    check('snapshot date is a real ISO date', !!headM && !isNaN(Date.parse(headM[1])));
    check('page note text is the snapshot note', els.snapshotNote.textContent.indexOf('CORDIS snapshot') !== -1);
    check('snapshotNoteText shows the snapshot date',
      exported.snapshotNoteText().indexOf(sandbox.window.EU_PARTNERS_SNAPSHOT.downloaded) !== -1);
    check('page note shows the partner count', els.snapshotNote.textContent.indexOf(String(partners.length)) !== -1);
    check('snapshotNoteText is the page function', typeof exported.snapshotNoteText === 'function');
    const savedSnap = sandbox.window.EU_PARTNERS_SNAPSHOT;
    delete sandbox.window.EU_PARTNERS_SNAPSHOT;
    check('without metadata the note falls back without a date',
      exported.snapshotNoteText().indexOf('downloaded') === -1 &&
      exported.snapshotNoteText().indexOf(String(partners.length)) !== -1);
    sandbox.window.EU_PARTNERS_SNAPSHOT = { downloaded: 'not-a-date', source: 'x' };
    check('a malformed snapshot date is never shown',
      exported.snapshotNoteText().indexOf('not-a-date') === -1);
    if (savedSnap !== undefined) sandbox.window.EU_PARTNERS_SNAPSHOT = savedSnap;
    // 11. Country landings (t_mocca_killua_eup_country_20261210_1796940000):
    //     ?country=<name or ISO> lands on that one country — its partner
    //     organisations and projects from the committed snapshot — shareable
    //     as a URL round-trip, never 0 for a listed country.
    check('resolveCountry resolves a full country name', exported.resolveCountry('Germany') === 'Germany');
    check('resolveCountry resolves an ISO code any case', exported.resolveCountry('DE') === 'Germany' && exported.resolveCountry('fr') === 'France');
    check('resolveCountry returns null for an unknown country', exported.resolveCountry('Atlantis') === null && exported.resolveCountry('XX') === null);
    check('resolveCountry returns null for an empty value', exported.resolveCountry('') === null && exported.resolveCountry(null) === null);
    check('every listed country resolves and has >=1 partner (never 0)',
      pickerCountries.every(c => exported.resolveCountry(c) === c && exported.partnersByCountry(c).length > 0));
    check('every listed country ISO code resolves to that country',
      pickerCountries.every(c => { const iso = partners.find(p => p.country === c).isoCode; return exported.resolveCountry(iso) === c; }));
    sandbox.location.search = '?country=Germany';
    const cl1 = exported.renderCountryLanding();
    check('country landing ?country=Germany lists its partners',
      cl1.kind === 'country' && cl1.country === 'Germany' && cl1.count === partners.filter(p => p.country === 'Germany').length && cl1.count > 0);
    check('country landing heading names the country',
      textOf(els.countryLanding).indexOf('Partners in Germany') !== -1);
    check('country landing shows the ISO code',
      textOf(els.countryLanding).indexOf('DE') !== -1);
    sandbox.location.search = '?country=DE';
    const cl2 = exported.renderCountryLanding();
    check('ISO country landing ?country=DE lands on Germany with the same count',
      cl2.country === 'Germany' && cl2.count === cl1.count);
    sandbox.location.search = '?country=fr';
    const cl3 = exported.renderCountryLanding();
    check('lowercase ISO country landing ?country=fr lands on France',
      cl3.country === 'France' && cl3.count === partners.filter(p => p.country === 'France').length);
    // shareable URL round-trip: render() writes the country to the hash,
    // readUrlFilters + landing restore it
    els.country.value = 'Germany'; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = ''; sandbox.location.hash = '';
    exported.render();
    const written = sandbox.history.calls[sandbox.history.calls.length - 1];
    check('render() writes #country=Germany for a country filter', written === '/#country=Germany');
    sandbox.location.search = '';
    sandbox.location.hash = written.slice(written.indexOf('#'));
    els.country.value = '';
    exported.readUrlFilters();
    const cl4 = exported.renderCountryLanding();
    check('URL round-trip: written hash link restores the same landing',
      els.country.value === 'Germany' && cl4.country === 'Germany' && cl4.count === cl1.count);
    // a legacy query-written link still round-trips through the fallback
    sandbox.location.hash = ''; sandbox.location.search = '?country=Germany';
    els.country.value = '';
    exported.readUrlFilters();
    const cl4b = exported.renderCountryLanding();
    check('legacy ?country= link still restores the same landing',
      els.country.value === 'Germany' && cl4b.country === 'Germany' && cl4b.count === cl1.count);
    sandbox.location.search = '?country=Atlantis';
    const cl5 = exported.renderCountryLanding();
    check('unknown country landing is an explicit empty state, not a fabricated partner',
      cl5.count === 0 && cl5.country === null && textOf(els.countryLanding).indexOf('No partners found for country Atlantis') !== -1);
    check('no country param renders no landing',
      (() => { sandbox.location.search = ''; return exported.renderCountryLanding() === null; })());
    // every picker country links to a landing that returns >=1 partner
    check('every country link targets its landing URL',
      pickerCountries.every(c => exported.countryLink(c).href === '/labs/eu-partner-finder/?country=' + encodeURIComponent(c)));
    exported.renderCountryLinks();
    const linkHrefs = hrefsOf(els.countryLinks);
    check('browse-by-country strip links every listed country once',
      pickerCountries.every(c => linkHrefs.indexOf('/labs/eu-partner-finder/?country=' + encodeURIComponent(c)) !== -1) &&
      linkHrefs.length >= pickerCountries.length);
    // a hostile country param is text, never an href
    sandbox.location.search = '?country=' + encodeURIComponent('x" onclick="alert(1)');
    const cl6 = exported.renderCountryLanding();
    check('hostile country param renders as text, never a link',
      cl6.count === 0 && hrefsOf(els.countryLanding).every(h => h.indexOf('onclick') === -1));
    const cardDest = exported.cardElement(partners[0]);
    check('result card links to its country landing',
      hrefsOf(cardDest).indexOf('/labs/eu-partner-finder/?country=' + encodeURIComponent(partners[0].country)) !== -1);
    sandbox.location.search = '';
    els.countryLanding.children = []; els.countryLanding.textContent = '';

    // 13. Hash share link: copy button, hashchange re-apply, print summary.
    // A malformed hash (bad encoding, unknown values, control chars) is
    // ignored safely and never blocks the first render.
    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = '';
    sandbox.location.hash = '#country=%E0%A4%A&type=Nope&sme=maybe&topic=%01%02hi';
    exported.readUrlFilters();
    exported.render();
    check('malformed hash values are ignored safely',
      els.country.value === '' && els.activityType.value === '' && els.smeFilter.value === '' &&
      els.topic.value === 'hi');
    check('malformed hash still renders the unfiltered snapshot',
      textOf(els.list).indexOf(partners[0].name) !== -1);
    check('malformed hash is cleaned out of the URL on render',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/#topic=hi');

    sandbox.location.hash = '#///not-a-query%%%';
    exported.readUrlFilters();
    exported.render();
    check('garbage hash that is not a query string never throws or empties the list',
      textOf(els.list).indexOf(partners[0].name) !== -1);

    // copy-link: copies the current share URL (origin + path + hash filters)
    els.country.value = 'Germany'; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = ''; sandbox.location.hash = '';
    sandbox.navigator = { clipboard: { writeText: t => { copied = t; return Promise.resolve(); } } };
    copied = null;
    return Promise.resolve(exported.copyLink()).then(() => {
      check('copy-link copies the hash share URL',
        copied === 'https://dulabx-company.github.io/#country=Germany');
      check('copy-link reports the copy', els.shareNote.textContent === 'Link copied.');

      // a pasted hash re-applies on hashchange without a reload
      els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
      sandbox.location.search = '';
      sandbox.location.hash = '#country=France&sme=true';
      sandboxWindow.fireEvent('hashchange');
      const franceSme = partners.filter(p => p.country === 'France' && p.sme === true);
      check('hashchange re-applies a pasted share link',
        els.country.value === 'France' && els.smeFilter.value === 'true' &&
        els.stats.textContent === franceSme.length + ' partner' + (franceSme.length !== 1 ? 's' : '') + ' found');

      // print summary mirrors the on-screen search as plain text rows
      els.country.value = 'Germany'; els.activityType.value = ''; els.smeFilter.value = 'true'; els.topic.value = '';
      sandbox.location.hash = '';
      els.printArea.children = []; els.printArea.textContent = '';
      exported.render();
      let printText = textOf(els.printArea);
      check('print summary names the search and its filters',
        printText.indexOf('EU Partner Finder — search summary') !== -1 &&
        printText.indexOf('Country: Germany') !== -1 && printText.indexOf('SME: SMEs only') !== -1);
      check('print summary rows carry name, country, programme and CORDIS id',
        (() => {
          const rows = partners.filter(p => p.country === 'Germany' && p.sme === true);
          const first = rows[0];
          const cordisId = (first.projectUrl.match(/\/project\/id\/(\d+)$/) || [])[1];
          return rows.length > 0 && printText.indexOf(first.name) !== -1 &&
            printText.indexOf('Germany') !== -1 && printText.indexOf(first.programme) !== -1 &&
            printText.indexOf(cordisId) !== -1;
        })());
      check('print summary excludes non-matching partners',
        printText.indexOf('NEW SOCKS') === -1);
      check('print summary is enabled when it has rows', els['print-summary'].disabled === false);
      els.topic.value = 'zzzz-no-such-topic';
      exported.render();
      printText = textOf(els.printArea);
      check('print summary is honest when it matches nothing',
        printText.indexOf('0 partners found.') !== -1 &&
        printText.indexOf('No partners match these filters') !== -1);
      check('print summary is disabled on an empty summary', els['print-summary'].disabled === true);
      els.topic.value = '';
      exported.render();
      check('print summary re-enables after the filter clears', els['print-summary'].disabled === false);
      sandbox.location.search = ''; sandbox.location.hash = '';

      // 14. Tick-to-shortlist parity with eu-partner-shortlist: per-row tick,
      //     tick-all-visible / untick-visible, count, honest empty states,
      //     and a printable shortlist. Ticks persist under the sibling key.
      check('shortlist key matches the sibling shortlist page', exported.SHORTLIST_KEY === 'eu-partner-shortlist-ids');
      check('shortlist starts empty in a fresh browser', exported.getSelectedIds().length === 0);
      check('shortlist count element shows 0 selected', els.selectedCount.textContent === '0 selected');
      check('empty shortlist shows an honest empty state', textOf(els.shortlistList).indexOf('Nothing ticked yet') !== -1);
      check('print shortlist is disabled while empty', els.printShortlist.disabled === true);
      check('clear shortlist is disabled while empty', els.clearShortlist.disabled === true);

      const tickCard = exported.cardElement(partners[0]);
      function findCheckboxes(node, out) {
        out = out || [];
        if (!node) return out;
        if (node.type === 'checkbox') out.push(node);
        (node.children || []).forEach(c => findCheckboxes(c, out));
        return out;
      }
      const boxes = findCheckboxes(tickCard);
      check('result card carries one tick checkbox', boxes.length === 1);
      check('tick checkbox starts unchecked for an unticked partner', boxes.length === 1 && boxes[0].checked === false);
      check('tick checkbox is labelled with the partner name', boxes.length === 1 && textOf(tickCard).indexOf(partners[0].name) !== -1);

      exported.toggleSelection(partners[0].id);
      check('ticking a partner adds it to the shortlist', exported.getSelectedIds().indexOf(String(partners[0].id)) !== -1);
      check('ticks persist to localStorage under the shared key',
        JSON.parse(sandbox.localStorage.getItem(exported.SHORTLIST_KEY)).indexOf(String(partners[0].id)) !== -1);
      check('shortlist count updates after ticking', els.selectedCount.textContent === '1 selected');
      check('shortlist lists the ticked partner', textOf(els.shortlistList).indexOf(partners[0].name) !== -1);
      check('a ticked card renders its checkbox checked',
        findCheckboxes(exported.cardElement(partners[0]))[0] && findCheckboxes(exported.cardElement(partners[0]))[0].checked === true);
      exported.toggleSelection(partners[0].id);
      check('unticking removes the partner', exported.getSelectedIds().length === 0);

      // tick all visible: only the visible ids are added, hidden ticks survive
      els.country.value = 'Germany'; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
      const germany = partners.filter(p => p.country === 'Germany');
      exported.tickAllVisible();
      check('tick-all-visible ticks every visible partner', exported.getSelectedIds().length === germany.length);
      check('tick-all-visible reports honestly', els.shortlistStatus.textContent.indexOf('Ticked ' + germany.length) !== -1);
      check('tick-all-visible keeps the count in sync', els.selectedCount.textContent === germany.length + ' selected');
      check('untick-visible becomes enabled when visible partners are ticked', els.untickVisible.disabled === false);
      exported.tickAllVisible();
      check('ticking all visible twice adds nothing new', exported.getSelectedIds().length === germany.length &&
        els.shortlistStatus.textContent.indexOf('already ticked') !== -1);

      // a hidden tick outside the filter survives untick-visible
      exported.toggleSelection(partners.find(p => p.country !== 'Germany').id);
      const withHidden = exported.getSelectedIds().length;
      exported.untickVisible();
      check('untick-visible removes only the visible ticks',
        exported.getSelectedIds().length === 1 && withHidden === germany.length + 1);
      check('untick-visible reports the removed count', els.shortlistStatus.textContent.indexOf('Unticked ' + germany.length) !== -1);
      exported.untickVisible();
      check('unticking visible again is an honest no-op', exported.getSelectedIds().length === 1 &&
        els.shortlistStatus.textContent.indexOf('nothing changed') !== -1);

      // empty-filter tick/untick are honest no-ops
      els.topic.value = 'zzzz-no-such-topic';
      exported.render();
      check('tick-all-visible is disabled when nothing matches', els.tickAllVisible.disabled === true);
      exported.tickAllVisible();
      check('tick-all-visible on no matches ticks nothing and says so',
        exported.getSelectedIds().length === 1 && els.shortlistStatus.textContent.indexOf('nothing to tick') !== -1);
      exported.untickVisible();
      check('untick-visible on no matches changes nothing and says so',
        exported.getSelectedIds().length === 1 && els.shortlistStatus.textContent.indexOf('nothing to untick') !== -1);
      els.topic.value = '';

      // printable shortlist: exactly the ticked partners, in snapshot order
      const hiddenTick = partners.find(p => p.country !== 'Germany');
      els.printArea.children = []; els.printArea.textContent = '';
      exported.renderShortlistPrint();
      let shortPrint = textOf(els.printArea);
      check('printable shortlist names itself and only the ticked partner',
        shortPrint.indexOf('shortlist summary') !== -1 && shortPrint.indexOf(hiddenTick.name) !== -1 &&
        shortPrint.indexOf(germany[0].name) === -1);
      check('printable shortlist carries the CORDIS id',
        shortPrint.indexOf((hiddenTick.projectUrl.match(/\/project\/id\/(\d+)$/) || [])[1]) !== -1);
      const ps = exported.printShortlist();
      check('printShortlist prints the ticked shortlist', ps.ok === true && ps.rows === 1);
      exported.clearShortlistSelection();
      check('clearing the shortlist empties ids and the count',
        exported.getSelectedIds().length === 0 && els.selectedCount.textContent === '0 selected' &&
        sandbox.localStorage.getItem(exported.SHORTLIST_KEY) === '[]');
      check('clearing reports honestly', els.shortlistStatus.textContent === 'Shortlist cleared.');
      exported.renderShortlistPrint();
      check('printable shortlist is honest when empty',
        textOf(els.printArea).indexOf('Nothing ticked yet') !== -1);
      const ps0 = exported.printShortlist();
      check('printShortlist refuses to print an empty shortlist', ps0.ok === false && ps0.rows === 0 &&
        els.shortlistStatus.textContent.indexOf('nothing to print') !== -1);
      els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
      exported.render();
      sandbox.location.search = ''; sandbox.location.hash = '';

      // 12. Docstring country-code count (Yuji review of labs #45): the count in
      //     build_partners.py's selection note must match ISO_TO_NAME, so the two
      //     never drift apart again. The 47 codes: EU-27 plus IS, NO, LI, CH,
      //     UK, ME, MK, RS, TR, BA, XK, AL, AM, GE, MD, UA, TN, IL, FO, GL.
      const bpSrc = fs.readFileSync(__dirname + '/build_partners.py', 'utf8');
      const docM = bpSrc.match(/EU-27 \+ associated countries \((\d+) codes\)/);
      check('build_partners.py docstring states the code count', !!docM);
      const isoBlock = bpSrc.match(/ISO_TO_NAME = \{([\s\S]*?)\n\}/);
      check('ISO_TO_NAME dict is present in build_partners.py', !!isoBlock);
      if (isoBlock) {
        const codes = [...isoBlock[1].matchAll(/'([A-Z]{2})':/g)].map(m => m[1]);
        check('ISO_TO_NAME holds EU-27 + 20 associated = 47 codes', codes.length === 47);
        check('ISO_TO_NAME keeps EU-27', ['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','EL','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE'].every(c => codes.includes(c)));
        check('ISO_TO_NAME keeps the 20 associated codes', ['IS','NO','LI','CH','UK','ME','MK','RS','TR','BA','XK','AL','AM','GE','MD','UA','TN','IL','FO','GL'].every(c => codes.includes(c)));
        check('docstring count matches ISO_TO_NAME size', !!docM && Number(docM[1]) === codes.length);
      }
      finish();
    });
  });
} else {
  finish();
}

function finish(){
  console.log(failed === 0 ? `PASS ${passed} checks` : `FAIL ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}