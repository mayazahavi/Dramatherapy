"""Build a portable review file from the synthetic acceptance screenshots only."""
from pathlib import Path
from base64 import b64encode
from shutil import which
import subprocess
from argparse import ArgumentParser
parser=ArgumentParser(description='Export synthetic browser screenshots as a self-contained gallery')
parser.add_argument('--child',action='store_true',help='Export the child journey instead of staff screens')
parser.add_argument('--review',action='store_true',help='Export the synthetic December review screenshots')
parser.add_argument('--guide-screens', type=Path, help='Full synthetic capture folder with entrance, guest and therapist states and gesture examples')
opts=parser.parse_args()
child,review=opts.child,opts.review
assert not (child and review)
from html import escape
root=Path(__file__).resolve().parents[1]
screens=root/'test-results'
def image(path,label,caption=''):
    assert path.is_file() and path.resolve().is_relative_to(screens) and not path.is_symlink()
    if which('cwebp'):
        data=subprocess.check_output(['cwebp','-quiet','-q','84',str(path),'-o','-'])
    else:
        from io import BytesIO
        from PIL import Image
        buffer=BytesIO()
        with Image.open(path) as source:
            source.save(buffer, format='WEBP', quality=84)
        data=buffer.getvalue()
    assert data[8:12]==b'WEBP'
    description = 'tip-' + '-'.join(path.relative_to(screens).with_suffix('').parts)
    described = f' aria-describedby="{escape(description)}"' if caption else ''
    button = '<button class="frame"'+described+'><img src="data:image/webp;base64,'+b64encode(data).decode()+'" alt=""><span>'+escape(label)+'</span></button>'
    if not caption:
        return button
    return f'<figure>{button}<figcaption id="{escape(description)}">{escape(caption)}</figcaption></figure>'
doc="""<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ממשק המטפלת | Dramatherapy</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f9f6fc;color:#311e41;font:17px/1.5 Arial,sans-serif}
main{max-width:1480px;margin:auto;padding:24px 4vw 80px}header{display:flex;align-items:baseline;gap:20px;justify-content:space-between;border-bottom:1px solid #d9cce2}header b{color:#763d8b}h1{font-size:clamp(25px,4vw,44px);margin:12px 0}h2{margin:30px 0 14px}a{color:#682c85}nav{display:flex;gap:24px;flex-wrap:wrap}
section{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(335px,100%),1fr))}button{font:inherit;cursor:pointer;border:1px solid #d6c1de;color:inherit;background:white;padding:7px 16px;border-radius:13px}button:hover,button:focus-visible{border-color:#7a469c;box-shadow:0 6px 18px #48215c25}
.frame{text-align:right;overflow:hidden;padding:0}img{display:block;width:100%}.frame span{display:block;padding:10px 14px;font-weight:bold}.frame img{aspect-ratio:16/9;object-fit:contain;object-position:top}dialog{background:#291737;border:0;padding:12px;border-radius:18px;color:white;width:fit-content;max-width:99vw;max-height:99dvh}dialog::backdrop{background:#1a0a29da}dialog img{width:auto;max-width:94vw;max-height:80dvh;object-fit:contain;margin:auto;border-radius:10px}dialog button{color:white;background:#503166;border-color:#9675a6}footer{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:9px 0 0}footer strong{margin-inline-end:auto}footer button{padding:6px 12px}
figure{margin:0;min-width:0}figure .frame{width:100%}figcaption{padding:8px 14px 16px;font-size:16px}
dialog[open]{display:flex;flex-direction:column;max-width:98vw}dialog img{min-height:0;max-width:100%}dialog footer{flex:none}
#tip{max-width:min(90vw,85ch);margin:8px auto 0;overflow:auto;max-height:24dvh;flex:none}#tip:empty{display:none}
@media(max-width:600px){footer strong{flex-basis:100%}footer{gap:8px}footer button{flex:1}#tip{max-height:36dvh}}
</style><main><header><h1>ממשק המטפלת</h1></header>
"""
if review:
    import re
    screens=root/'docs/preview/review'
    listing=(root/'docs/review-screens-he.md').read_text()
    doc=doc.replace('ממשק המטפלת',escape(listing.splitlines()[0].removeprefix('# ')))
    doc+='<p>כל הדוגמאות צולמו עם נתונים בדויים. לחצו על תמונה להגדלה. בחלון שנפתח אפשר לדפדף גם עם מקשי החצים.</p>'
    sections=re.split(r'^## ',listing,flags=re.M)[1:]
    assert len(sections)==4
    doc+='<nav>'+''.join(f'<a href="#s{n}">{escape(s.splitlines()[0])}</a>' for n,s in enumerate(sections))+'</nav>'
    for n,s in enumerate(sections):
        if n: doc+='</section>'
        doc+=f'<h2 id="s{n}">{escape(s.splitlines()[0])}</h2><section>'
        entries=re.findall(r'^!\[(.+?)\]\(preview/review/([a-z-]+[.]jpg)\)\n\n([^\n]+)$',s,re.M)
        assert entries and len(entries)==s.count('](preview/review/') and all(t.strip() and not t.startswith(('![','<')) for _,_,t in entries)
        for label,file,caption in entries:
            doc+=image(screens/file,label,caption)
else:
    role='child' if child else 'therapist'
    if child:
        doc=doc.replace('ממשק המטפלת','ממשק הילד')
    if opts.guide_screens:
        screens=opts.guide_screens.resolve(strict=True)
    ids=['entry','circle','gestures','stage','partner','art','exit']
    if not child:
        ids.insert(1,'room')
    sections=[]
    used=set()
    for line in (root/'scripts/guides'/f'{role}.txt').read_text().splitlines():
        if line.startswith('# '):
            sections.append((ids[len(sections)],escape(line[2:]),[]))
        elif line.strip():
            key,title,caption=line.split('|')
            assert key not in used and caption.strip()
            used.add(key)
            if key.isnumeric():
                path=screens/f'{role}-states'/f'{key}.jpg'
            elif key in ('home','login','dashboard','details','permissions','invitation','equipment','demo'):
                if not opts.guide_screens and key=='demo': continue
                path=screens/'entrance'/f'{key}.png'
            elif opts.guide_screens:
                path=screens/'gesture'/f'{role}-{key}.jpg'
            else:
                continue
            sections[-1][2].append((path,title,caption))
    assert len(sections)==len(ids)
    sections=[row for row in sections if row[2]]
    doc+='<nav>'+''.join(f'<a href="#{key}">{title}</a>' for key,title,_ in sections)+'</nav>'
    doc+='<p>כל הצילומים מתוך מפגשי תרגול עם נתונים בדויים. לחצו להגדלה ודפדפו בחצים.</p>'
    for n,(key,title,frames) in enumerate(sections):
        if n: doc+='</section>'
        doc+=f'<h2 id="{key}">{title}</h2><section>'
        doc+=''.join(image(*frame) for frame in frames)
doc+='''</section></main><dialog aria-labelledby="label" aria-describedby="tip"><img alt=""><footer><strong id="label"></strong><button id="previous">הקודם</button><button id="next">הבא</button><button id="close">סגירה</button></footer><p id="tip"></p></dialog>
<script>
const d=document.querySelector('dialog'),all=[...document.querySelectorAll('.frame')];let i=0;
function show(n){
  i=(n+all.length)%all.length;
  const current=all[i], tip=document.getElementById('tip');
  d.querySelector('img').src=current.querySelector('img').src;
  document.getElementById('label').textContent=current.textContent;
  tip.textContent=current.closest('figure')?.querySelector('figcaption')?.textContent || '';
  tip.scrollTop=0;
  if(!d.open)d.showModal()
}
all.forEach((b,n)=>b.onclick=()=>show(n));document.getElementById('next').onclick=()=>show(i+1);document.getElementById('previous').onclick=()=>show(i-1);document.getElementById('close').onclick=()=>d.close();d.onkeydown=e=>{if(e.key==='ArrowLeft')show(i+1);if(e.key==='ArrowRight')show(i-1)}
</script></html>'''
expected=26 if review else ((43 if child else 50) if opts.guide_screens else (30 if child else 35))
assert doc.count('<figcaption ')==expected
assert doc.count('data:image/webp;base64,')==expected and '#join=' not in doc and 'joinHost=' not in doc
target=root/'docs'/('review-gallery.html' if review else 'child-gallery.html' if child else 'therapist-gallery.html')
target.write_text(doc, encoding='utf-8')
assert target.read_text(encoding='utf-8')==doc
print(f'Verified {expected} screens and captions in {target.name}')
