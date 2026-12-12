"""Package project-owned source only. Never enumerate private runtime directories."""
from pathlib import Path
import os, tempfile, zipfile
root = Path(__file__).resolve().parents[1]
sources = [root/x for x in ('.gitignore','.env.example','README.md','package.json','package-lock.json','web/index.html','web/package.json','web/tsconfig.json','web/vite.config.ts','server/package.json','server/tsconfig.json','media/package.json','media/server.js','media/server.d.ts','media/react.tsx')]
dirs = ('web/src','server/src','server/test','media/test','tests','database','docs','scripts')
allowed = {'.md','.mjs','.js','.ts','.tsx','.css','.json','.sql','.py'}
for d in dirs:
    sources += [p for p in (root/d).rglob('*') if p.is_file() and p.suffix in allowed]
sources.append(root/'server/README.md')
sources += [root/'docs'/f for f in ('therapist-gallery.html','child-gallery.html','POC-checklist-he.html')]
# Enumerate only authored assets and previews from synthetic sessions.
sources += [root/'docs/preview'/(name+'.png') for name in
            ('home','login','circle','classroom','garden-drawing','mobile-home','mobile-stage')]
sources += [root/'web/src/assets'/(name+'.webp') for name in
            ('foyer','mobile','studio','stage','garden','classroom','portal','study','lounge','playhouse')]
sources += [root/'web/src/assets'/name for name in
            ('rubik-he.woff2','rubik-latin.woff2','Rubik-OFL.txt')]
assert all(p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root) for p in sources)
# A shareable archive must never include actual secrets, even if one is pasted in a source file.
secrets = [(root/'.local'/f).read_bytes().strip() for f in ('staff-key','staff-key-2','shared-staff-key','shared-staff-key-2','media-key','media-secret','postgres-password','test-facilitator-password') if (root/'.local'/f).is_file()]
cloud = root/'.local/livekit-cloud.json'
if cloud.is_file():
    import json
    secrets += [v.encode() for v in json.loads(cloud.read_text()).values() if isinstance(v,str) and len(v)>8]
shared = root/'.local/supabase.json'
if shared.is_file():
    import json
    cfg=json.loads(shared.read_text())
    secrets += [cfg[k].encode() for k in ('user','password','host')]
paths = sorted(set(sources)); entries = {}
for p in paths:
    name = p.relative_to(root)
    if any(s.startswith('.') for s in name.parts) and str(name) not in ('.env.example','.gitignore'):raise ValueError('Unexpected hidden source')
    data = p.read_bytes()
    if any(value and value in data for value in secrets):raise ValueError('Secret detected in shareable source')
    entries['psychodrama/'+str(name)]=data
out=root/'deliverables';out.mkdir(exist_ok=True)
with tempfile.NamedTemporaryFile(dir=out,suffix='.zip',delete=False) as tmp: temp=Path(tmp.name)
with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_DEFLATED) as archive:
    for name,data in entries.items():archive.writestr(name,data)
with zipfile.ZipFile(temp) as a:
    assert a.testzip() is None and set(a.namelist())==set(entries)
    assert all(a.read(name)==data for name,data in entries.items())
os.replace(temp,out/'psychodrama-poc.zip')
print(f'Packaged and verified {len(entries)} source and documentation files.')
