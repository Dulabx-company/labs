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
  const ids = ['country', 'activityType', 'smeFilter', 'topic', 'stats', 'list', 'results', 'copyStatus', 'search', 'reset', 'copy', 'detail'];
  ids.forEach(id => { els[id] = makeEl(); });
  const document = { getElementById: id => els[id] || (els[id] = makeEl()),
    createElement: () => makeEl(),
    createTextNode: (txt) => { const n = makeEl(); n.textContent = String(txt); return n; },
    execCommand: () => false,
    body: { appendChild() {}, removeChild() {} } };
  // URLSearchParams is a Web global, not a JS built-in, so the vm context needs it injected.
  const sandbox = { window: { EU_PARTNERS: partners }, document, navigator: {}, console,
    URLSearchParams,
    location: { pathname: '/', search: '', href: '/' },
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
    '(function(){' + inline[1] + '; return {cardElement: cardElement, safeUrl: safeUrl, render: render, copyNames: copyNames, readUrlFilters: readUrlFilters, syncUrl: syncUrl, projectIdOf: projectIdOf, projectPartners: projectPartners, partnersByOrg: partnersByOrg, renderDetail: renderDetail, requestedDetail: requestedDetail};})()',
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

    // 6. Shared search: filters are written to the URL and restored on reload.
    const expectedQs = new URLSearchParams({
      country: 'Germany', type: 'Research Organisations', sme: 'true', topic: 'marine'
    }).toString();
    els.country.value = 'Germany';
    els.activityType.value = 'Research Organisations';
    els.smeFilter.value = 'true';
    els.topic.value = 'marine';
    exported.render();
    check('render() writes the active filters to the URL',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/?' + expectedQs);

    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    sandbox.location.search = '?' + expectedQs;
    exported.readUrlFilters();
    check('readUrlFilters restores a shared search from the URL',
      els.country.value === 'Germany' && els.activityType.value === 'Research Organisations' &&
      els.smeFilter.value === 'true' && els.topic.value === 'marine');

    els.country.value = '';
    sandbox.location.search = '?country=Atlantis';
    exported.readUrlFilters();
    check('readUrlFilters ignores a country that is not in the data', els.country.value === '');

    // 6b. Topic restore is clamped: control chars stripped, capped at 120 chars.
    els.topic.value = '';
    sandbox.location.search = '?topic=' + encodeURIComponent('\u0001\u0007' + 'x'.repeat(500));
    exported.readUrlFilters();
    check('topic restore strips control chars and caps at 120 chars',
      els.topic.value.length === 120 && !/[\u0000-\u001f\u007f]/.test(els.topic.value) && els.topic.value === 'x'.repeat(120));
    els.topic.value = '';
    sandbox.location.search = '?topic=' + encodeURIComponent('marine biology');
    exported.readUrlFilters();
    check('short clean topic restores unchanged', els.topic.value === 'marine biology');
    els.topic.value = '';
    sandbox.location.search = '?country=France';
    exported.readUrlFilters();
    check('empty topic leaves the input empty', els.topic.value === '');

    els.country.value = ''; els.activityType.value = ''; els.smeFilter.value = ''; els.topic.value = '';
    exported.render();
    check('clearing the filters clears the URL query',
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
    check('changing the country select writes the URL without Search',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/?' + new URLSearchParams({ country: 'France' }).toString());
    els.activityType.value = 'Research Organisations';
    els.country.value = 'Germany';
    (els.activityType.handlers.change || []).forEach(fn => fn());
    check('changing the type select writes the URL without Search',
      sandbox.history.calls[sandbox.history.calls.length - 1] === '/?' +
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
      byPid['101288379'] && byPid['101288379'].length === 3 &&
      exported.projectPartners('101288379').length === 3);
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
    finish();
  });
} else {
  finish();
}

function finish(){
  console.log(failed === 0 ? `PASS ${passed} checks` : `FAIL ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}