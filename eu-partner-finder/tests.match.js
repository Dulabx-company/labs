// Regression guards for the topic filter and the embedded data.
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

check('topic "marine" finds partners', topic('marine').length > 0);
check('topic "bioeconomy" finds partners (it is in the project title)', topic('bioeconomy').length > 0);
check('topic "horizon 2020" finds partners', topic('horizon 2020').length > 0);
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

console.log(failed === 0 ? `PASS ${passed} checks` : `FAIL ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);