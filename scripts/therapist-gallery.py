"""Build a portable review file from the synthetic acceptance screenshots only."""
from pathlib import Path
from base64 import b64encode
from shutil import which
import subprocess
from argparse import ArgumentParser
parser=ArgumentParser(description='Export synthetic browser screenshots as a self-contained gallery')
parser.add_argument('--child',action='store_true',help='Export the child journey instead of staff screens')
parser.add_argument('--review',action='store_true',help='Export the synthetic December review screenshots')
opts=parser.parse_args()
child,review=opts.child,opts.review
assert not (child and review)
from html import escape
root=Path(__file__).resolve().parents[1]
screens=root/'test-results'
entrance=[('home','כניסה למערכת'),('login','התחברות מטפלת'),('dashboard','עמוד הבית'),('details','הגדרת מפגש'),('permissions','הרשאות התחלתיות'),('invitation','הזמנה למפגש'),('equipment','הכנה ובדיקת ציוד')]
states='''מעגל הפתיחה
משתתפים ובקשות כניסה
סבב דופק
בחירת פעילות חימום
משחק כדור
העברת חפץ דמיוני
תרגילי תנועה
הגדרת משחק תפקידים
שחקנים וקהל
בקשת חילופי תפקידים
לאחר החילוף
שינוי גודל הגוף
בקשה להצטרף ככפיל
כפיל על הבמה
הכיסא הריק
שליטה בתנועה
אביזרים ותחפושות
ציור על דמות
העלאת תמונת רקע
יצירת רקע
הרשאות לקבוצה ולמשתתף
ניהול מטפלת נוספת
מרכז ההתראות
הגדרות המפגש והמדיה
שיתוף במעגל
אישור סיום
המפגש הסתיים
השהיה והתאוששות'''.splitlines()
assert len(states)==28
if child:
    states='''כניסה מהזמנה אישית
הכנה ובדיקת ציוד
חדר המתנה
המעגל שלי
תנועה במרחב
סבב דופק בתור שלי
מסירת כדור
העברת חפץ דמיוני
תרגיל תיאטרון
תנוחות בתרגיל תנועה
צפייה בסצנה
משחק בתפקיד
בימוי הסיפור שלי
שינוי גודל הגוף שלי
בקשת חילופי תפקידים
המתנה לאישור חילוף
אחרי החילוף
בקשה להיות כפיל
כפיל פעיל
עבודה מול הכיסא הריק
הכלים שלי
אביזרים ותחפושות
ציור על הדמות
בחירת תפאורה
יצירת רקע ישירות על הבמה
חזרה למעגל שיתוף
יציאה אישית
סיום המפגש
השהיה וחזרה
קישור סגור או בקשה שנדחתה'''.splitlines()
    assert len(states)==30
def image(path,label):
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
    return '<button class="frame"><img src="data:image/webp;base64,'+b64encode(data).decode()+'" alt=""><span>'+escape(label)+'</span></button>'
doc="""<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ממשק המטפלת | Dramatherapy</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f9f6fc;color:#311e41;font:17px/1.5 Arial,sans-serif}
main{max-width:1480px;margin:auto;padding:24px 4vw 80px}header{display:flex;align-items:baseline;gap:20px;justify-content:space-between;border-bottom:1px solid #d9cce2}header b{color:#763d8b}h1{font-size:clamp(25px,4vw,44px);margin:12px 0}h2{margin:30px 0 14px}a{color:#682c85}nav{display:flex;gap:24px;flex-wrap:wrap}
section{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(335px,100%),1fr))}button{font:inherit;cursor:pointer;border:1px solid #d6c1de;color:inherit;background:white;padding:7px 16px;border-radius:13px}button:hover,button:focus-visible{border-color:#7a469c;box-shadow:0 6px 18px #48215c25}
.frame{text-align:right;overflow:hidden;padding:0}img{display:block;width:100%}.frame span{display:block;padding:10px 14px;font-weight:bold}.frame img{aspect-ratio:16/9;object-fit:contain;object-position:top}dialog{background:#291737;border:0;padding:12px;border-radius:18px;color:white;width:fit-content;max-width:99vw;max-height:99dvh}dialog::backdrop{background:#1a0a29da}dialog img{width:auto;max-width:94vw;max-height:80dvh;object-fit:contain;margin:auto;border-radius:10px}dialog button{color:white;background:#503166;border-color:#9675a6}footer{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:9px 0 0}footer strong{margin-inline-end:auto}footer button{padding:6px 12px}
</style><main><header><h1>ממשק המטפלת</h1></header>
"""
if review:
    import re
    screens=root/'docs/preview/review'
    doc=doc.replace('ממשק המטפלת','התנסות עם נתונים בדויים | 14.12.2026')
    listing=(root/'docs/review-screens-he.md').read_text()
    sections=re.split(r'^## ',listing,flags=re.M)[1:]
    assert len(sections)==4
    doc+='<nav>'+''.join(f'<a href="#s{n}">{escape(s.splitlines()[0])}</a>' for n,s in enumerate(sections))+'</nav>'
    for n,s in enumerate(sections):
        if n: doc+='</section>'
        doc+=f'<h2 id="s{n}">{escape(s.splitlines()[0])}</h2><section>'
        for label,file in re.findall(r'^!\[(.+?)\]\(preview/review/([a-z-]+[.]jpg)\)$',s,re.M):
            doc+=image(screens/file,label)
elif child:
    doc=doc.replace('ממשק המטפלת','ממשק הילד')
    sections=[('entry','כניסה והכנה',1,3),('circle','מעגל וחימום',4,10),('stage','על הבמה ובקהל',11,20),('art','כלים ויצירה',21,25),('exit','שיתוף וסיום',26,30)]
    doc+='<nav>'+''.join(f'<a href="#{key}">{title}</a>' for key,title,_,_ in sections)+'</nav>'
    for key,title,first,last in sections:
        if first>1: doc+='</section>'
        doc+=f'<h2 id="{key}">{title}</h2><section>'
        doc+=''.join(image(screens/'child-states'/f'{n:02}.jpg',f'{n:02} · {states[n-1]}') for n in range(first,last+1))
else:
    doc+='<nav><a href="#entry">כניסה והכנה</a><a href="#room">28 מצבים בחדר המפגש</a></nav><h2 id="entry">כניסה והכנה</h2><section>'
    doc+=''.join(image(screens/'entrance'/(k+'.png'),title) for k,title in entrance)
    doc+='</section><h2 id="room">חדר המפגש</h2><section>'
    doc+=''.join(image(screens/'therapist-states'/f'{n:02}.jpg',f'{n:02} · {title}') for n,title in enumerate(states,1))
doc+='''</section></main><dialog aria-labelledby="label"><img alt=""><footer><strong id="label"></strong><button id="previous">הקודם</button><button id="next">הבא</button><button id="close">סגירה</button></footer></dialog>
<script>
const d=document.querySelector('dialog'),all=[...document.querySelectorAll('.frame')];let i=0;
function show(n){i=(n+all.length)%all.length;d.querySelector('img').src=all[i].querySelector('img').src;document.getElementById('label').textContent=all[i].textContent;if(!d.open)d.showModal()}
all.forEach((b,n)=>b.onclick=()=>show(n));document.getElementById('next').onclick=()=>show(i+1);document.getElementById('previous').onclick=()=>show(i-1);document.getElementById('close').onclick=()=>d.close();d.onkeydown=e=>{if(e.key==='ArrowLeft')show(i+1);if(e.key==='ArrowRight')show(i-1)}
</script></html>'''
assert doc.count('data:image/webp;base64,')==(26 if review else 30 if child else 35) and '#join=' not in doc and 'joinHost=' not in doc
target=root/'docs'/('review-gallery.html' if review else 'child-gallery.html' if child else 'therapist-gallery.html')
target.write_text(doc, encoding='utf-8')
assert target.read_text(encoding='utf-8')==doc
print('Verified 26 review screens.' if review else 'Verified 30 child states.' if child else 'Verified 7 setup screens and 28 meeting states.')
