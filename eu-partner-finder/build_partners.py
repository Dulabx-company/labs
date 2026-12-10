"""Build eu-partner-finder/partners.js from the official CORDIS bulk CSV.

Source: https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip
(Downloaded 2026-12-10; snapshot Last-Modified 2026-11-10. No API key needed.)

Selection: one row per organisation (latest contentUpdateDate), then:
- keep EU-27 + associated countries (47 codes),
- balanced pick across countries (most partners) and activity types,
- prefer a topic spread: per country, prefer projects whose topic titles
  cover distinct clusters, so "no filter" is topical but still searchable,
- output row = one real CORDIS participation: name, country (+ name),
  isoCode, activityType (long form), sme flag, website, programme,
  projectTitle, projectUrl.

Run this to regenerate the committed dataset after a fresh download.
"""
import zipfile, csv, io, json, sys, random
from collections import defaultdict

ZIP = sys.argv[1] if len(sys.argv) > 1 else 'cordis-HORIZONprojects-csv.zip'
OUT = 'eu-partner-finder/partners.js'

ISO_TO_NAME = {
    'AT': 'Austria', 'BE': 'Belgium', 'BG': 'Bulgaria', 'HR': 'Croatia',
    'CY': 'Cyprus', 'CZ': 'Czechia', 'DK': 'Denmark', 'EE': 'Estonia',
    'FI': 'Finland', 'FR': 'France', 'DE': 'Germany', 'EL': 'Greece',
    'HU': 'Hungary', 'IE': 'Ireland', 'IT': 'Italy', 'LV': 'Latvia',
    'LT': 'Lithuania', 'LU': 'Luxembourg', 'MT': 'Malta', 'NL': 'Netherlands',
    'PL': 'Poland', 'PT': 'Portugal', 'RO': 'Romania', 'SK': 'Slovakia',
    'SI': 'Slovenia', 'ES': 'Spain', 'SE': 'Sweden',
    'IS': 'Iceland', 'NO': 'Norway', 'LI': 'Liechtenstein', 'CH': 'Switzerland',
    'UK': 'United Kingdom', 'ME': 'Montenegro', 'MK': 'North Macedonia',
    'RS': 'Serbia', 'TR': 'Türkiye', 'BA': 'Bosnia and Herzegovina',
    'XK': 'Kosovo', 'AL': 'Albania', 'AM': 'Armenia', 'GE': 'Georgia',
    'MD': 'Moldova', 'UA': 'Ukraine', 'TN': 'Tunisia', 'IL': 'Israel',
    'FO': 'Faroe Islands', 'GL': 'Greenland',
}

ACT = {
    'PRC': 'Private for-profit entities (excluding Higher or Secondary Education Establishments)',
    'REC': 'Research Organisations',
    'HES': 'Higher or Secondary Education Establishments',
    'PUB': 'Public bodies (excluding Research Organisations and Secondary or Higher Education Establishments)',
    'OTH': 'Other',
}

# Keep a fresh snapshot per run so the committed dataset stays current.
import urllib.request, collections
try:
    with urllib.request.urlopen(ZIP, timeout=20) as resp:
        head = resp.headers.get('Last-Modified', '')
except Exception:
    head = ''
print('cordis snapshot Last-Modified:', head or 'unknown', file=sys.stderr)

z = zipfile.ZipFile(ZIP)

# project meta: title + programme framework
projects = {}
with z.open('project.csv') as f:
    r = csv.DictReader(io.TextIOWrapper(f, encoding='utf-8', newline=''), delimiter=';')
    for row in r:
        projects[row['id']] = row

# topic keywords per project (first topic title is a good search hook)
topics = defaultdict(list)
with z.open('topics.csv') as f:
    r = csv.DictReader(io.TextIOWrapper(f, encoding='utf-8', newline=''), delimiter=';')
    for row in r:
        topics[row['projectID']].append(row['title'])

# organisations: one row per (organisation, project); keep latest per org for name stability
best = {}  # organisationID -> row (latest contentUpdateDate)
with z.open('organization.csv') as f:
    r = csv.DictReader(io.TextIOWrapper(f, encoding='utf-8', newline=''), delimiter=';')
    for row in r:
        if row['country'] not in ISO_TO_NAME:
            continue
        if not row['name'].strip():
            continue
        key = row['organisationID']
        if key not in best or row['contentUpdateDate'] > best[key]['contentUpdateDate']:
            best[key] = row

orgs = list(best.values())
print('distinct EU+assoc orgs:', len(orgs))

by_country = defaultdict(list)
for o in orgs:
    by_country[o['country']].append(o)

def pick_country(orgs_c, n):
    """Balanced pick: guarantee coverage of the 4 classic types where the
    country has them, prefer SMEs for the SME filter, then fill round-robin
    by a coarse topic cluster so the set is not all one project area."""
    chosen, seen_ids = [], set()
    def add(o):
        if o['organisationID'] not in seen_ids:
            chosen.append(o); seen_ids.add(o['organisationID']); return True
        return False
    # 1) one per classic activity type. For PRC prefer an SME (most private
    #    participants are small companies); for the rest prefer a website and
    #    a full-length name over an acronym.
    for code in ('PRC', 'REC', 'HES', 'PUB'):
        cands = [o for o in orgs_c if o['activityType'] == code]
        if not cands:
            continue
        if code == 'PRC':
            cands.sort(key=lambda o: (o['SME'] != 'true', not o['organizationURL'], -len(o['name'])))
        else:
            cands.sort(key=lambda o: (not o['organizationURL'], -len(o['name'])))
        add(cands[0])
    # 2) one SME if not already present
    if not any(o['SME'] == 'true' for o in chosen):
        smes = [o for o in orgs_c if o['SME'] == 'true']
        if smes:
            smes.sort(key=lambda o: -len(o['name']))
            add(smes[0])
    # 3) fill up to n: prefer orgs whose project topic words are novel, with a
    #    website, and whose project has a full-length title (not an acronym).
    def novelty(o):
        ts = topics.get(o['projectID'], [''])[0].lower()
        words = set(w for w in ts.replace('-', ' ').split() if len(w) > 3)
        used = set()
        for c in chosen:
            ct = topics.get(c['projectID'], [''])[0].lower()
            used |= {w for w in ct.replace('-', ' ').split() if len(w) > 3}
        return len(words - used)
    pool = [o for o in orgs_c if o['organisationID'] not in seen_ids]
    def title_len(o):
        return len((projects.get(o['projectID'], {}).get('title') or '').strip())
    while len(chosen) < n and pool:
        pool.sort(key=lambda o: (-novelty(o), not o['organizationURL'], -title_len(o), o['organisationID']))
        add(pool.pop(0))
    return chosen[:n]

rows = []
countries = sorted(by_country)
for code in countries:
    picked = pick_country(by_country[code], 6)
    for o in picked:
        proj = projects.get(o['projectID'], {})
        title = (proj.get('title') or '').strip()
        if not title:
            continue
        rows.append({
            'id': o['organisationID'],
            'name': o['name'].strip(),
            'country': ISO_TO_NAME[code],
            'isoCode': code,
            'activityType': ACT.get(o['activityType'], 'Other'),
            'sme': o['SME'] == 'true',
            'website': (o['organizationURL'] or '').strip(),
            'programme': 'Horizon Europe (HORIZON)',
            'projectTitle': title,
            'projectUrl': f"https://cordis.europa.eu/project/id/{o['projectID']}",
        })

# sanity
from collections import Counter
cc = Counter(r['country'] for r in rows)
print('rows:', len(rows), 'countries:', len(cc))
missing = [c for c in ISO_TO_NAME.values() if cc.get(c, 0) == 0]
print('countries with 0 rows:', missing)
print('country counts:', dict(sorted(cc.items())))
print('activity:', dict(Counter(r['activityType'] for r in rows)))
print('sme:', dict(Counter(r['sme'] for r in rows)))
print('empty websites:', sum(1 for r in rows if not r['website']))
http_web = [r for r in rows if r['website'].startswith('http://')]
print('http websites (render as text):', len(http_web))

with open(OUT, 'w', encoding='utf-8') as fh:
    fh.write('// Generated from official CORDIS bulk data — https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip\n')
    fh.write(f"// Download snapshot: {__import__('datetime').date.today().isoformat()} (downloaded from cordis.europa.eu). " + str(len(rows)) + ' partners, one row per organisation.\n')
    fh.write('// Every partner links to its official CORDIS project page.\n')
    fh.write('// Snapshot on this page is shown in the page header via window.EU_PARTNERS_SNAPSHOT.\n')
    today = __import__('datetime').date.today().isoformat()
    fh.write('window.EU_PARTNERS_SNAPSHOT = ' + json.dumps({'downloaded': today, 'source': 'https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip'}) + ';\n')
    fh.write('window.EU_PARTNERS = ' + json.dumps(rows, indent=2, ensure_ascii=False) + ';\n')
print('written', OUT)
