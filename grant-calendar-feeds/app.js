'use strict';
// Grant Deadline Calendar Feeds — lists pre-generated per-region ICS feeds
// from the live GrantScout dataset (https://dulabx-company.github.io/grantscout/).
// Data source: calendar-feeds.json (region -> filename map) served by GrantScout.

const FEEDS_MAP_URL = 'https://dulabx-company.github.io/grantscout/calendar-feeds.json';
const ICS_BASE_URL = 'https://dulabx-company.github.io/grantscout/';

const feedsContent = document.getElementById('feeds-content');

function safeHref(v) {
  const s = String(v == null ? '' : v).trim();
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):(?=\/\/)/.exec(s);
  if (!m || m[1].toLowerCase() !== 'https') return null;
  if (/[\s\u0000-\u0020\u007f<>"]/.test(s)) return null;
  const authority = s.slice(s.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.indexOf('@') !== -1) return null;
  return s;
}

function regionGroupKey(region) {
  const r = String(region).toLowerCase();
  const gulf = ['gcc', 'saudi arabia', 'uae', 'qatar', 'oman', 'kuwait', 'bahrain'];
  const nordics = ['nordics', 'nordic', 'denmark', 'norway', 'finland', 'sweden', 'iceland'];
  const euCountries = ['austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czechia', 'denmark', 'estonia', 'finland', 'france', 'germany', 'greece', 'hungary', 'ireland', 'italy', 'latvia', 'lithuania', 'luxembourg', 'malta', 'netherlands', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia', 'spain', 'sweden'];
  if (gulf.includes(r)) return 'Gulf';
  if (nordics.includes(r)) return 'Nordics';
  if (euCountries.includes(r) || r === 'eu') return 'EU';
  return 'Other';
}

function groupRegions(feedsMap) {
  const groups = { Gulf: [], Nordics: [], EU: [], Other: [] };
  for (const [region, filename] of Object.entries(feedsMap)) {
    const group = regionGroupKey(region);
    groups[group].push({ region, filename });
  }
  // Sort within each group
  for (const group of Object.values(groups)) {
    group.sort((a, b) => a.region.localeCompare(b.region));
  }
  return groups;
}

function renderFeeds(feedsMap) {
  const groups = groupRegions(feedsMap);
  const sections = [];

  const groupOrder = ['Gulf', 'Nordics', 'EU', 'Other'];
  const groupLabels = {
    Gulf: 'Gulf (GCC member states + GCC regional)',
    Nordics: 'Nordics',
    EU: 'EU (EU-level + member states)',
    Other: 'Other regions'
  };

  for (const groupKey of groupOrder) {
    const feeds = groups[groupKey];
    if (!feeds.length) continue;

    let html = `<div class="region-group"><h3>${groupLabels[groupKey]}</h3>`;
    html += '<table class="feeds-table"><thead><tr><th>Region</th><th>Feed URL</th><th>Action</th></tr></thead><tbody>';

    for (const { region, filename } of feeds) {
      const url = safeHref(ICS_BASE_URL + filename);
      if (!url) continue;
      const slug = filename.replace('.ics', '');
      html += `<tr>
        <td>${escapeHtml(region)}</td>
        <td><code>${escapeHtml(url)}</code></td>
        <td>
          <button class="copy-btn" data-url="${escapeHtml(url)}" data-slug="${escapeHtml(slug)}" aria-label="Copy ${escapeHtml(region)} feed URL">Copy link</button>
        </td>
      </tr>`;
    }

    html += '</tbody></table></div>';
    sections.push(html);
  }

  feedsContent.innerHTML = sections.join('') || '<p class="error">No feeds available.</p>';

  // Wire copy buttons
  feedsContent.querySelectorAll('.copy-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const url = btn.dataset.url;
      try {
        await navigator.clipboard.writeText(url);
        btn.textContent = 'Copied!';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copy link';
          btn.classList.remove('copied');
        }, 2000);
      } catch (e) {
        btn.textContent = 'Failed';
        setTimeout(() => { btn.textContent = 'Copy link'; }, 2000);
      }
    });
  });
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadFeeds() {
  try {
    const res = await fetch(FEEDS_MAP_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const feedsMap = await res.json();
    renderFeeds(feedsMap);
  } catch (err) {
    feedsContent.innerHTML = `<p class="error">Could not load feeds: ${escapeHtml(err.message)}. <a href="${escapeHtml(FEEDS_MAP_URL)}" rel="noopener">Try the raw JSON</a>.</p>`;
  }
}

loadFeeds();

// Exposed for tests
window.GrantCalendarFeeds = {
  FEEDS_MAP_URL,
  ICS_BASE_URL,
  safeHref,
  regionGroupKey,
  groupRegions,
  escapeHtml,
};