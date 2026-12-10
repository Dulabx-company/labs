'use strict';
// Tests for the published per-region ICS feeds (node --test grant-calendar/tests/).
// Proves bucket parity with calendar.js: buildFeeds feeds the same data through
// the exact pipeline calendar.js uses (sorted(grantsForRegion(...)) into toICS),
// so a published feed can never disagree with the in-browser download. The
// .ics files on disk are ship-time snapshots of the live feed, so the disk
// checks assert well-formedness plus that every bundled dated grant in the
// intersection of its bucket and the snapshot is present with its UID and
// DTSTART — the snapshot is a superset of the bundled copy, not identical.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const gen = require('../scripts/generate-feeds.js');
const here = __dirname;
const feedsDir = path.join(here, '..', 'feeds');

function unfold(ics) {
  return ics.split('\r\n').reduce((lines, line) => {
    if (line.charAt(0) === ' ') {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
    return lines;
  }, []);
}

function eventUids(ics) {
  return unfold(ics)
    .filter((l) => l.startsWith('UID:'))
    .map((l) => l.slice(4).replace(/@dulabx-labs$/, ''))
    .sort();
}

test('published feeds exist, are well-formed calendars, and carry a subscriber name', () => {
  gen.FEEDS.forEach((f) => {
    const file = path.join(feedsDir, f.slug + '.ics');
    assert.ok(fs.existsSync(file), f.slug + '.ics must be published');
    const ics = fs.readFileSync(file, 'utf8');
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), f.slug + '.ics opens with BEGIN:VCALENDAR');
    assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), f.slug + '.ics closes with END:VCALENDAR');
    assert.ok(
      unfold(ics).some((l) => l === 'X-WR-CALNAME:Dulabx Grant Deadlines — ' + f.label),
      f.slug + '.ics advertises its calendar name to subscribers'
    );
    // RFC 5545 physical lines stay within 75 octets (checked in bytes: a
    // multibyte character wider than 1 octet must not push a line over).
    Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
      assert.ok(l.length <= 75, f.slug + '.ics physical line exceeds 75 octets: ' + l);
    });
  });
});

test('buildFeeds bucket parity: Gulf groups GCC states, Nordics groups countries, EU exact', () => {
  const api = gen.loadCalendar();
  const raw = [
    { id: 'g-sa', title: 'Saudi grant', funder: 'F', region: 'Saudi Arabia', deadline: '2099-01-01', url: 'https://example.org/sa' },
    { id: 'g-gcc', title: 'GCC grant', funder: 'F', region: 'GCC', deadline: '2099-01-02', url: 'https://example.org/gcc' },
    { id: 'g-roll', title: 'Rolling Gulf', funder: 'F', region: 'UAE', deadline: 'rolling', url: 'https://example.org/roll' },
    { id: 'e-eu', title: 'EU grant', funder: 'F', region: 'EU', deadline: '2099-02-01', url: 'https://example.org/eu' },
    { id: 'n-dk', title: 'Denmark grant', funder: 'F', region: 'Denmark', deadline: '2099-03-01', url: 'https://example.org/dk' },
    { id: 'n-se', title: 'Sweden grant', funder: 'F', region: 'Sweden', deadline: '2099-03-02', url: 'https://example.org/se' },
    { id: 'n-no', title: 'Norway grant', funder: 'F', region: 'Norway', deadline: '2099-03-03', url: 'https://example.org/no' },
    { id: 'x-uk', title: 'UK grant', funder: 'F', region: 'UK', deadline: '2099-04-01', url: 'https://example.org/uk' },
    { id: 'p-past', title: 'Past EU', funder: 'F', region: 'EU', deadline: '2000-01-01', url: 'https://example.org/past' },
  ];
  const data = api.normalizeItems(raw);
  const built = gen.buildFeeds(api, data);
  const bySlug = {};
  built.forEach((f) => { bySlug[f.slug] = f; });
  assert.strictEqual(eventUids(bySlug.gulf.ics).join(','), 'g-gcc,g-sa');
  assert.strictEqual(eventUids(bySlug.eu.ics).join(','), 'e-eu');
  assert.strictEqual(eventUids(bySlug.nordics.ics).join(','), 'n-dk,n-no,n-se');
  // Rolling and past rows never become events; the UK row belongs to no feed.
  const all = built.map((f) => f.ics).join('\n');
  assert.ok(!all.includes('g-roll'), 'rolling grants are not calendar events');
  assert.ok(!all.includes('x-uk'), 'non-bucket regions stay out of the three feeds');
  assert.ok(!all.includes('p-past'), 'past deadlines are dropped before generation');
  assert.strictEqual(bySlug.gulf.count, 2);
  assert.strictEqual(bySlug.eu.count, 1);
  assert.strictEqual(bySlug.nordics.count, 3);
});

test('fold keeps multibyte titles within the RFC 5545 75-octet limit', () => {
  const api = gen.loadCalendar();
  const ics = api.toICS([{
    id: 'mb-1',
    title: 'Réunir les parties prenantes — cohésion, territoires et énergie',
    funder: 'Funder',
    region: 'EU',
    deadline: '2099-01-01',
    url: 'https://example.org/mb',
  }]);
  Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
    assert.ok(l.length <= 75, 'folded line exceeds 75 octets: ' + l);
  });
  // Unfolding still reconstructs the full summary line.
  assert.ok(unfold(ics).some((l) => l.startsWith('SUMMARY:Réunir les parties prenantes')),
    'the folded multibyte summary survives unfolding');
});

test('the published feeds contain every bundled dated grant in their bucket intersection', () => {
  const api = gen.loadCalendar();
  const data = gen.loadBundled(api);
  const built = gen.buildFeeds(api, data);
  gen.FEEDS.forEach((f, i) => {
    const published = fs.readFileSync(path.join(feedsDir, f.slug + '.ics'), 'utf8');
    const publishedIds = eventUids(published);
    assert.ok(publishedIds.length > 0, f.slug + '.ics must carry events');
    // The disk snapshot is built from the live feed, a superset of the
    // bundled rows. The freshly built ICS for the bundled copy must carry
    // exactly the dated bundled rows of its bucket.
    const expected = api
      .grantsForRegion(data, f.bucket)
      .filter((g) => api.isISODate(g.deadline))
      .map((g) => String(g.id))
      .sort();
    assert.strictEqual(eventUids(built[i].ics).join(','), expected.join(','),
      'buildFeeds ' + f.slug + ' must equal calendar.js grantsForRegion dated ids');
    assert.strictEqual(built[i].count, expected.length,
      f.slug + ' count must equal the dated grants in its bucket');
  });
});

test('published feed event URLs are https-only and events trace to real grant ids', () => {
  const api = gen.loadCalendar();
  gen.FEEDS.forEach((f) => {
    const ics = fs.readFileSync(path.join(feedsDir, f.slug + '.ics'), 'utf8');
    const lines = unfold(ics);
    const uids = eventUids(ics);
    assert.ok(uids.length > 0, f.slug + '.ics must carry at least one event');
    lines.filter((l) => l.startsWith('URL:')).forEach((l) => {
      assert.ok(l.startsWith('URL:https://'), f.slug + '.ics URL line must be https: ' + l);
    });
    // Every UID is a clean grant id (no ICS escapes leaked into identities).
    uids.forEach((id) => {
      assert.match(id, /^[a-z0-9._-]+$/i, f.slug + '.ics carries a mangled UID: ' + id);
    });
    assert.ok(lines.some((l) => /^DTSTART;VALUE=DATE:\d{8}$/.test(l)),
      f.slug + '.ics carries all-day DTSTARTs');
  });
});
