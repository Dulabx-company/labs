"""Every project folder has index.html and README.md, and projects.json lists exactly the folders."""
import json, re, sys
from pathlib import Path
root = Path(__file__).resolve().parent.parent
problems = []
projects = json.loads((root / "projects.json").read_text())
slugs = set()
for p in projects:
    missing = {"slug", "name", "summary", "status"} - set(p)
    if missing: problems.append(f"projects.json entry missing {sorted(missing)}: {p}")
    if not re.fullmatch(r"[a-z0-9-]+", str(p.get("slug", ""))): problems.append(f"bad slug {p.get('slug')!r}")
    if p.get("status") not in ("alpha", "beta", "live"): problems.append(f"bad status for {p.get('slug')}")
    slugs.add(p.get("slug"))
folders = {d.name for d in root.iterdir() if d.is_dir() and not d.name.startswith(".") and d.name != "scripts"}
for f in sorted(folders - slugs): problems.append(f"folder {f}/ is not listed in projects.json")
for s in sorted(slugs - folders): problems.append(f"projects.json lists {s} but there is no {s}/ folder")
for s in sorted(slugs & folders):
    for need in ("index.html", "README.md"):
        if not (root / s / need).is_file(): problems.append(f"{s}/{need} is missing")
print("\n".join(problems) or f"OK {len(slugs)} project(s)")
sys.exit(1 if problems else 0)
