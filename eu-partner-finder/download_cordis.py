"""Download CORDIS bulk CSV zip file."""
import urllib.request
import os

ZIP_URL = 'https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip'
ZIP_LOCAL = 'cordis-HORIZONprojects-csv.zip'

try:
    with urllib.request.urlopen(ZIP_URL, timeout=30) as resp:
        print('Status:', resp.status)
        print('Last-Modified:', resp.headers.get('Last-Modified', 'unknown'))
        data = resp.read()
        print('Size:', len(data), 'bytes')
        with open(ZIP_LOCAL, 'wb') as f:
            f.write(data)
        print('Saved as', ZIP_LOCAL)
except Exception as e:
    print('Error:', e)