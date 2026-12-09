'use strict';
// Matches GCC startup profiles (country, sector, stage) against grant programmes.
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched first
// and filtered to GCC regions (UAE, Saudi Arabia, Qatar, Bahrain, Oman,
// Kuwait, and the GCC-wide programmes), so this checker never drifts from
// GrantScout. The bundled grants.js array (window.GCC_GRANTS) is only a
// fallback, used if the fetch fails or returns nothing usable.
// Grant text is rendered via textContent only — never innerHTML — and only
// absolute https:// URLs become links; anything else (javascript:, data:,
// protocol-relative, scheme-less) renders as plain text.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var GCC_REGIONS = ['UAE', 'Saudi Arabia', 'Qatar', 'Bahrain', 'Oman', 'Kuwait', 'GCC'];
var ROLLING = 'rolling';

// Keep only entries that carry the fields the card renders, are not past
// their deadline, and belong to a GCC region. A deadline is 'rolling' or an
// ISO date (YYYY-MM-DD); anything else is dropped rather than invented.
// Returns null when the payload is not a grant list at all.
function normalizeItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = new Date().toISOString().slice(0, 10);
  var out = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    if (GCC_REGIONS.indexOf(g.region) === -1) return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (deadline !== ROLLING && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return;
    if (deadline !== ROLLING && deadline < today) return;
    if (!g.title || !g.funder || !g.region) return;
    var sectors = Array.isArray(g.sectors)
      ? g.sectors.map(function (s) { return String(s); }).filter(Boolean)
      : [];
    out.push({
      id: g.id == null ? '' : String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      sectors: sectors,
      deadline: deadline,
      url: g.url == null ? '' : String(g.url),
      summary: g.summary == null ? '' : String(g.summary),
    });
  });
  return out;
}

// Only absolute https:// URLs may become links. The value is assigned via
// the href property (never innerHTML) and whitespace, quotes or angle
// brackets are rejected outright. URLs with embedded credentials
// (https://user:pass@host/...) are rejected too: the host a reader sees
// is not the host the link opens.
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function normalize(s) { return String(s || '').toLowerCase().trim(); }

function sectorMatches(grantSectors, sectorTerm) {
  if (!sectorTerm) return true;
  var term = normalize(sectorTerm);
  return (grantSectors || []).some(function (s) {
    return normalize(s).includes(term) || term.includes(normalize(s));
  });
}

function stageMatches(grant, stage) {
  if (!stage) return '';
  var text = normalize(grant.title) + ' ' + normalize(grant.summary);
  var ideas = ['idea', 'pre-seed', 'seed', 'concept', 'prototype', 'proof-of-concept', 'early'];
  var startups = ['startup', 'start-up', 'founder', 'launch', 'early-stage'];
  var growth = ['scale', 'growth', 'expansion', 'series', 'established', 'later-stage'];
  var research = ['research', 'researcher', 'phd', 'doctorate', 'study', 'analysis', 'fellowship', 'scholar'];
  if (stage === 'idea' && ideas.some(function (k) { return text.includes(k); })) return 'Seems early-stage';
  if (stage === 'startup' && startups.some(function (k) { return text.includes(k); })) return 'Startup-focused';
  if (stage === 'growth' && growth.some(function (k) { return text.includes(k); })) return 'Growth/Scale-up focused';
  if (stage === 'research' && research.some(function (k) { return text.includes(k); })) return 'Research-oriented';
  return '';
}

// Build one result card with textContent only (no innerHTML with grant data).
function cardElement(g, reason) {
  var card = document.createElement('div');
  card.className = 'result-card';
  var h3 = document.createElement('h3');
  var href = safeHref(g.url);
  if (href) {
    var a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = g.title;
    h3.appendChild(a);
  } else {
    h3.textContent = g.title;
  }
  card.appendChild(h3);
  var meta = document.createElement('p');
  var strong = function (label) {
    var b = document.createElement('strong');
    b.textContent = label;
    return b;
  };
  meta.appendChild(strong('Funder:'));
  meta.appendChild(document.createTextNode(' ' + g.funder + ' | '));
  meta.appendChild(strong('Region:'));
  meta.appendChild(document.createTextNode(' ' + g.region + ' | '));
  meta.appendChild(strong('Deadline:'));
  meta.appendChild(document.createTextNode(' ' + g.deadline));
  card.appendChild(meta);
  var summary = document.createElement('p');
  summary.textContent = g.summary;
  card.appendChild(summary);
  if (reason) {
    var p = document.createElement('p');
    p.className = 'match-reason';
    p.textContent = reason;
    card.appendChild(p);
  }
  return card;
}

var DATA = normalizeItems(window.GCC_GRANTS) || [];
var countrySel = document.getElementById('country');
var sectorInput = document.getElementById('sector');
var stageSel = document.getElementById('stage');
var checkBtn = document.getElementById('check');
var resultsDiv = document.getElementById('results');
var countDiv = document.getElementById('count');
var listDiv = document.getElementById('list');
var statusDiv = document.getElementById('status');

function render() {
  var country = countrySel.value;
  var sector = sectorInput.value;
  var stage = stageSel.value;
  listDiv.textContent = '';
  resultsDiv.hidden = false;
  var found = 0;
  DATA.forEach(function (g) {
    if (country && g.region !== country && g.region !== 'GCC') return;
    if (!sectorMatches(g.sectors, sector)) return;
    found++;
    listDiv.appendChild(cardElement(g, stageMatches(g, stage)));
  });
  if (found === 0) {
    countDiv.textContent = 'No matching programmes found — try adjusting your selection.';
  } else {
    countDiv.textContent = found + ' matching programme' + (found > 1 ? 's' : '') + '.';
  }
}

// Fetch the live GrantScout feed. Any failure (network, HTTP, unusable
// shape, or no GCC grants left after filtering) keeps the bundled copy.
function loadLive() {
  if (typeof fetch !== 'function') return Promise.resolve(DATA);
  return fetch(FEED_URL)
    .then(function (res) {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then(function (raw) {
      var items = normalizeItems(raw);
      if (!items || items.length === 0) throw new Error('grant feed returned no usable GCC grants');
      DATA = items;
      if (statusDiv) statusDiv.textContent = 'Showing live GrantScout data (' + DATA.length + ' GCC programmes).';
      render();
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled grants:', err && err.message);
      }
      if (statusDiv) statusDiv.textContent = 'Live GrantScout feed unavailable — showing the bundled copy (' + DATA.length + ' GCC programmes).';
      return DATA;
    });
}

checkBtn.addEventListener('click', render);
var livePromise = loadLive();

// Exposed for the regression tests (tests/eligibility.test.js).
window.EligibilityChecker = {
  FEED_URL: FEED_URL,
  GCC_REGIONS: GCC_REGIONS,
  safeHref: safeHref,
  normalizeItems: normalizeItems,
  sectorMatches: sectorMatches,
  stageMatches: stageMatches,
  cardElement: cardElement,
  getData: function () { return DATA; },
  render: render,
  ready: livePromise,
};
