'use strict';
// Grant-alerts digest: grants closing in the next 30 days, soonest first.
// A region selector filters the digest (All regions by default); the choice
// is shareable as ?region=<name> (case-insensitive, unknown values fall back
// to All regions — the same rule GrantScout uses for its region view).
//
// Data source: the live GrantScout feed
// (https://dulabx-company.github.io/grantscout/grants.json) is fetched first
// so this page never drifts from GrantScout. The bundled grants.js snapshot
// is only a fallback, used if the fetch fails or returns nothing usable.
// Only grants with an ISO deadline between today and today+30 are listed;
// "rolling" and past entries never appear in a 30-day alert digest.
//
// Rendering is textContent-only (never innerHTML). Only absolute https://
// URLs become links — URLs with embedded credentials (userinfo) are rejected
// too, because the host a reader sees is not the host the link opens.
//
// Browser-local email subscription: registering stores the address in
// localStorage only (key SUBSCRIBE_KEY) so we can show it back, offer a
// remove action, and prove no backend exists yet. Nothing is ever sent;
// the page copy says reminders are not being sent until early access opens.
// The address is rendered via textContent only.

var FEED_URL = 'https://dulabx-company.github.io/grantscout/grants.json';
var WINDOW_DAYS = 30;
var SUBSCRIBE_KEY = 'grant-alerts-email';

// Only absolute https:// URLs may become links. Whitespace, quotes or angle
// brackets are rejected outright, as is any authority containing '@'
// (embedded credentials): the host a reader sees would not be the host the
// link opens.
function safeHref(v) {
  var s = String(v == null ? '' : v).trim();
  var m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>\"]/.test(s)) return null;
  var authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  var d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Keep only entries the digest can honestly show, closing within the window
// [today, today + WINDOW_DAYS] (both ends inclusive, string-compared ISO).
// Returns null when the payload is not a grant list at all.
function digestItems(raw) {
  var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.grants) ? raw.grants : null);
  if (!list) return null;
  var today = todayStr();
  var horizon = addDays(today, WINDOW_DAYS);
  var out = [];
  list.forEach(function (g) {
    if (!g || typeof g !== 'object') return;
    var deadline = String(g.deadline == null ? '' : g.deadline).trim();
    if (!isISODate(deadline)) return;
    if (deadline < today || deadline > horizon) return;
    if (!g.id || !g.title || !g.funder || !g.region) return;
    out.push({
      id: String(g.id),
      title: String(g.title),
      funder: String(g.funder),
      region: String(g.region),
      deadline: deadline,
      url: g.url == null ? '' : String(g.url),
    });
  });
  out.sort(function (a, b) {
    if (a.deadline !== b.deadline) return a.deadline < b.deadline ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  return out;
}

function daysUntil(dateStr) {
  var ms = Date.parse(dateStr + 'T00:00:00Z') - Date.parse(todayStr() + 'T00:00:00Z');
  return Math.round(ms / 86400000);
}

// --- Region filter (shareable as ?region=<name>) ---

function distinctRegions(items) {
  var seen = {};
  var out = [];
  (items || []).forEach(function (g) {
    if (g && g.region && !seen[g.region]) { seen[g.region] = true; out.push(g.region); }
  });
  out.sort(function (a, b) { return a.localeCompare(b); });
  return out;
}

// Resolve a region param/selection against the regions actually present.
// '', null and unknown values mean "all regions" (null expected = canonical miss).
function resolveRegionParam(value, regions) {
  if (!value) return '';
  var want = String(value).trim().toLowerCase();
  if (!want) return '';
  var list = regions || [];
  for (var i = 0; i < list.length; i++) {
    if (String(list[i]).toLowerCase() === want) return list[i];
  }
  return '';
}

function filterByRegion(items, region) {
  if (!region) return (items || []).slice();
  return (items || []).filter(function (g) { return g.region === region; });
}

function regionFromUrl() {
  try {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      var v = new URLSearchParams(window.location.search).get('region');
      return v || '';
    }
  } catch (e) { /* malformed search string: treat as no region */ }
  return '';
}

function bundledData() {
  return window.ALERT_GRANTS || [];
}

// --- Browser-local subscription (no backend, nothing sent) ---

function isEmailLike(s) {
  return typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

// Storage may be absent (private mode, tests). Every access is guarded.
function emailStorage() {
  try {
    return (typeof localStorage !== 'undefined' && localStorage) || null;
  } catch (e) {
    return null;
  }
}

function storedEmail() {
  var store = emailStorage();
  if (!store) return '';
  try {
    var v = store.getItem(SUBSCRIBE_KEY);
    return typeof v === 'string' ? v : '';
  } catch (e) {
    return '';
  }
}

function storeEmail(email) {
  var store = emailStorage();
  if (!store) return false;
  try {
    store.setItem(SUBSCRIBE_KEY, email);
    return true;
  } catch (e) {
    return false;
  }
}

function clearStoredEmail() {
  var store = emailStorage();
  if (!store) return;
  try {
    store.removeItem(SUBSCRIBE_KEY);
  } catch (e) {
    // Nothing to remove if storage is blocked.
  }
}

var subForm = document.getElementById('subscribe-form');
var subInput = document.getElementById('subscribe-email');
var subStatus = document.getElementById('subscribe-status');
var subRemove = document.getElementById('subscribe-remove');

function refreshSubscribeUI() {
  var saved = storedEmail();
  if (subRemove) subRemove.hidden = !saved;
  if (subInput && saved) subInput.value = saved;
  if (subStatus) {
    subStatus.textContent = saved
      ? 'Registered for the launch heads-up: ' + saved +
        ' (saved in this browser only — no email is sent until early access opens).'
      : '';
  }
}

function handleSubscribeSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  var email = subInput ? String(subInput.value || '').trim() : '';
  if (!isEmailLike(email)) {
    if (subStatus) {
      subStatus.textContent = 'Please enter a valid email address (nothing was saved).';
    }
    return { ok: false };
  }
  if (!storeEmail(email)) {
    if (subStatus) {
      subStatus.textContent = 'This browser will not save the address — nothing was sent.';
    }
    return { ok: false };
  }
  refreshSubscribeUI();
  return { ok: true, email: email };
}

function handleSubscribeRemove() {
  clearStoredEmail();
  if (subInput) subInput.value = '';
  refreshSubscribeUI();
  if (subStatus) subStatus.textContent = 'Your saved email was removed from this browser.';
  return { ok: true };
}

if (subForm && subForm.addEventListener) {
  subForm.addEventListener('submit', handleSubscribeSubmit);
}
if (subRemove && subRemove.addEventListener) {
  subRemove.addEventListener('click', handleSubscribeRemove);
}

var DATA = digestItems(bundledData()) || [];
var rowsBody = document.getElementById('rows');
var count = document.getElementById('count');
var empty = document.getElementById('empty');
var hint = document.getElementById('hint');
var scope = document.getElementById('scope');
var regionSelect = document.getElementById('region');
var DESIRED_REGION = regionFromUrl();

function visibleItems() {
  var regions = distinctRegions(DATA);
  return filterByRegion(DATA, resolveRegionParam(DESIRED_REGION, regions));
}

function syncRegionOptions() {
  if (!regionSelect) return;
  var regions = distinctRegions(DATA);
  var current = resolveRegionParam(DESIRED_REGION, regions);
  DESIRED_REGION = current;
  // Rebuild options with textContent only (never innerHTML).
  if (regionSelect.replaceChildren) regionSelect.replaceChildren();
  else regionSelect.textContent = '';
  var all = document.createElement('option');
  all.value = '';
  all.textContent = 'All regions';
  regionSelect.append(all);
  regions.forEach(function (r) {
    var opt = document.createElement('option');
    opt.value = r;
    opt.textContent = r;
    regionSelect.append(opt);
  });
  regionSelect.value = current;
  if (regionSelect._listenersAttached !== true && regionSelect.addEventListener) {
    regionSelect.addEventListener('change', function () {
      DESIRED_REGION = regionSelect.value || '';
      try {
        if (window.history && window.history.replaceState) {
          var url = window.location.pathname;
          var q = DESIRED_REGION ? '?region=' + encodeURIComponent(DESIRED_REGION) : '';
          window.history.replaceState(null, '', url + q);
        }
      } catch (e) { /* URL sync is best-effort */ }
      render();
    });
    regionSelect._listenersAttached = true;
  }
}

function render() {
  var items = visibleItems();
  syncRegionOptions();
  rowsBody.textContent = '';
  items.forEach(function (g) {
    var tr = document.createElement('tr');
    var td1 = document.createElement('td');
    td1.className = 'date';
    td1.textContent = g.deadline;
    var td2 = document.createElement('td');
    td2.className = 'in';
    var n = daysUntil(g.deadline);
    td2.textContent = n <= 0 ? 'closes today' : 'in ' + n + ' day' + (n === 1 ? '' : 's');
    if (n <= 7) {
      var soon = document.createElement('span');
      soon.className = 'badge';
      soon.textContent = 'closing soon';
      td2.append(document.createTextNode(' '));
      td2.append(soon);
    }
    var td3 = document.createElement('td');
    var href = safeHref(g.url);
    if (href) {
      var a = document.createElement('a');
      a.href = href;
      a.textContent = g.title;
      a.rel = 'noopener';
      td3.append(a);
    } else {
      td3.textContent = g.title;
    }
    var td4 = document.createElement('td');
    td4.textContent = g.funder;
    var td5 = document.createElement('td');
    td5.textContent = g.region;
    tr.append(td1, td2, td3, td4, td5);
    rowsBody.append(tr);
  });
  var activeRegion = resolveRegionParam(DESIRED_REGION, distinctRegions(DATA));
  count.textContent = items.length + ' grant' + (items.length === 1 ? '' : 's') +
    ' closing in the next ' + WINDOW_DAYS + ' days' +
    (activeRegion ? ' in ' + activeRegion : '');
  empty.hidden = items.length > 0;
  if (empty.textContent) {
    empty.textContent = activeRegion
      ? 'No grants in ' + activeRegion + ' close in the next ' + WINDOW_DAYS + ' days.'
      : 'No grants close in the next ' + WINDOW_DAYS + ' days.';
  }
}

// Fetch the live GrantScout feed. Any failure (network, HTTP, unusable
// shape, or nothing closing in the window) keeps the bundled snapshot.
function loadLive() {
  if (typeof fetch !== 'function') return Promise.resolve(DATA);
  return fetch(FEED_URL)
    .then(function (res) {
      if (!res.ok) throw new Error('grant feed HTTP ' + res.status);
      return res.json();
    })
    .then(function (raw) {
      var items = digestItems(raw);
      if (!items || items.length === 0) throw new Error('grant feed returned no grants closing in the next ' + WINDOW_DAYS + ' days');
      DATA = items;
      render();
      if (hint) hint.textContent = '';
      return DATA;
    })
    .catch(function (err) {
      if (window.console && console.warn) {
        console.warn('Live GrantScout feed unavailable, keeping bundled snapshot:', err && err.message);
      }
      if (hint) hint.textContent = 'Live GrantScout feed unavailable — showing the bundled snapshot.';
      return DATA;
    });
}

if (scope) {
  scope.textContent = 'Grants closing between ' + todayStr() + ' and ' + addDays(todayStr(), WINDOW_DAYS) + ', soonest first.';
}
refreshSubscribeUI();
render();
var livePromise = loadLive();

// Exposed for the regression tests (tests/alerts.test.js).
window.GrantAlerts = {
  FEED_URL: FEED_URL,
  WINDOW_DAYS: WINDOW_DAYS,
  SUBSCRIBE_KEY: SUBSCRIBE_KEY,
  isEmailLike: isEmailLike,
  storedEmail: storedEmail,
  storeEmail: storeEmail,
  clearStoredEmail: clearStoredEmail,
  handleSubscribeSubmit: handleSubscribeSubmit,
  handleSubscribeRemove: handleSubscribeRemove,
  refreshSubscribeUI: refreshSubscribeUI,
  safeHref: safeHref,
  isISODate: isISODate,
  digestItems: digestItems,
  daysUntil: daysUntil,
  addDays: addDays,
  distinctRegions: distinctRegions,
  resolveRegionParam: resolveRegionParam,
  filterByRegion: filterByRegion,
  regionFromUrl: regionFromUrl,
  visibleItems: visibleItems,
  setRegion: function (v) { DESIRED_REGION = v || ''; render(); },
  getRegion: function () { return resolveRegionParam(DESIRED_REGION, distinctRegions(DATA)); },
  syncRegionOptions: syncRegionOptions,
  render: render,
  getData: function () { return DATA; },
  ready: livePromise,
};
