"""Render the repository's Hebrew requirements list to a searchable offline copy."""
from collections import Counter
from html import escape
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
source = root / 'docs/POC-checklist-he.md'
if not source.exists():
    source = root / 'deliverables/POC-checklist-he.md'
markdown = source.read_text(encoding='utf8')
status = ['קיים', 'חלקי', 'חסר', 'להחלטה', 'מחוץ לגרסה']
counts = Counter()
groups, origins, rows = [], set(), []
entries = markdown[markdown.index('## כניסה וחשבונות'):markdown.index('## מפתח לפי')]
for part in re.split(r'^## ', entries, flags=re.M)[1:]:
    title = part.splitlines()[0]
    items = []
    for mark, key, label, state, role, info, audit in re.findall(
            r'^- \[([ x])\] \*\*(\d{3}) · (.*?)\*\* \| (.*?) \| (.*?)(?:<br>|  )\n  (.*?)(?:<br>|  )\n  (.*)$',
            part, re.M):
        assert int(key) == len(rows) + 1 and state in status
        assert (mark == 'x') == (state == 'קיים')
        counts[state] += 1
        rows.append(key)
        tags = audit.split(' · ')[-1].split(' / ')
        origins.update(name for name in tags if not re.match(r'N?FR-\d+', name))
        items.append(f'''<article id="r{key}" data-state="{status.index(state)}" data-source="{escape('|'.join(tags))}">
        <a href="#r{key}" aria-label="קישור לסעיף {key}">{key}</a>
        <div><h3>{escape(label)}</h3><p>{escape(info)}</p>
        <small>{escape(role)} · {escape(audit)}</small></div>
        <b>{'✓ ' if mark=='x' else ''}{escape(state)}</b></article>''')
    assert len(items) == part.count('- [') and items
    groups.append((title,items))
assert f'**{len(rows)} סעיפים ותתי־סעיפים**' in markdown
for name, suffix in zip(status, ['קיימים','חלקיים','חסרים','להחלטה','מחוץ לגרסה']):
    assert f'{counts[name]} {suffix}' in markdown
index = re.findall(r'^- (N?FR-\d+) · סעיפים ([\d, ]+)$', markdown, re.M)
assert len(index) == 48
links = ''.join(f'<button data-fr="{fr}" data-ids="{ids}">{fr}</button>' for fr,ids in index)
def options(values):
    return ''.join('<option>'+escape(v)+'</option>' for v in values)
cards = ''.join(f'<button data-state="{i}" aria-pressed="false"><strong>{counts[name]}</strong> {name}</button>'
                for i,name in enumerate(status))
content = ''.join(f'<details open><summary>{escape(title)} <span>{len(items)}</span></summary>'+''.join(items)+'</details>'
                  for title,items in groups)
scope = 'מסמך פנימי לצוות בלבד' if source.parent.name == 'deliverables' else 'גרסת הצוות להדגמה'
date = re.search(r'\*\*(\d\d\.\d\d\.\d{4})',markdown)[1]
html = '''<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>דרישות ובדיקות | Dramatherapy</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#271f36;background:#faf9fc;font:17px/1.5 Arial,sans-serif}
main,header>div{width:min(1130px,93%);margin:auto}header{color:white;background:#372048;padding:26px 0 31px}
header div div,nav,.line,.search{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header div div{color:#eadbf0;font-size:.91rem}header strong{font-size:1.15rem}h1{font-size:clamp(30px,4vw,43px);line-height:1.16;margin:21px 0 12px}p{margin:0 0 6px}
header p{max-width:780px;color:#f7eefd}main{padding:20px 0 60px}button,input,select{font:inherit;border:1px solid #cfc6d9;background:white;color:inherit;border-radius:10px;padding:9px 13px}button,summary{cursor:pointer}
button:hover,summary:hover{background:#f3eef8}button:focus-visible,a:focus-visible,summary:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #8a4dbe;outline-offset:2px}
button[aria-pressed=true]{background:#553071;color:white;border-color:#553071}
nav button{flex:1 1 auto;text-align:start}nav strong{display:block;font-size:1.65rem;line-height:1.2;font-variant-numeric:tabular-nums}
.search{align-items:end;margin:16px 0 8px}.search label{display:grid;gap:5px;font-size:.91em;flex:1;min-width:160px;font-weight:bold}.search select,.search input{width:100%;min-width:0;font-weight:400;height:46px}.search label:first-child{flex:1.6}.search button{height:46px}
.line{font-size:.93em;margin:10px auto 8px}.line button{border:0;background:none;color:#653083;text-decoration:underline}.line span{font-weight:bold}
details{margin-block:13px;border:1px solid #e2dce8;border-radius:12px;background:white}
summary{font-size:1.1em;font-weight:700;padding:15px 18px;border-radius:12px;color:#432454}
summary span{float:left;color:#695676;font-size:.9em}article{display:grid;grid-template-columns:45px 1fr auto;align-items:start;padding:19px;gap:15px;border-top:1px solid #ebe6ed;scroll-margin:18px;overflow-wrap:anywhere}
article:target{background:#fffbea;box-shadow:inset -4px 0 0 #b27822}
article a{color:#795789;text-decoration:none;font-size:.92rem;letter-spacing:.06em;font-variant-numeric:tabular-nums;padding-top:3px}article a:hover{text-decoration:underline}
h3{font-size:1.06em;margin:0 0 4px;line-height:1.35}article p{color:#42374e}small{color:#685b71;font-size:.85rem;display:block}
article b{font-size:.88rem;line-height:1.35;padding:5px 11px;border-radius:7px;background:#eeeaf0;color:#55495d}
article[data-state="0"] b{background:#e1f3eb;color:#145b43}
article[data-state="1"] b{background:#fff1d2;color:#784411}
article[data-state="2"] b{background:#ffeaeb;color:#93253e}
article[data-state="3"] b{background:#e5edfd;color:#224e81}
#fr{background:none;border:none;margin:0}#fr summary{font-size:.94em;padding:10px 0}#fr div{display:flex;gap:6px;flex-wrap:wrap}#fr button{font-size:.85em;padding:8px}
#guide{font-size:.9em;color:#5c4b6a}#empty{text-align:center;padding:38px 5px}footer{margin-top:27px;color:#594665}
[hidden]{display:none!important}
@media(max-width:700px){body{font-size:16px}header{padding:18px 0}nav{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}nav button{font-size:.87rem;padding:8px}nav strong{font-size:1.35rem}.search{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.search label{min-width:0}.search label:first-child,.search button{grid-column:1/-1}article{grid-template-columns:1fr auto;gap:8px;padding:13px}article div{grid-column:1/-1;grid-row:2}article b{grid-column:2;grid-row:1}summary{font-size:1em;padding:13px}.line{gap:3px}.line button{padding:7px 2px}}
@media print{nav,.search,#fr,.line button,footer{display:none}main,header>div{width:100%}body{font-size:11pt}body,header,header p,header div div{background:white;color:black}header{padding:0}article{break-inside:avoid;padding:9px}details{border:0}}
</style></head>
''' + f'''
<body><header><div><div><strong lang="en" dir="ltr">Dramatherapy</strong><span>{scope} · {date}</span></div>
<h1>דרישות ובדיקות למפגש</h1>
<p>סעיפים 001-180 שומרים על המספור המקורי. סעיפים 181-219 עוסקים בממשק המטפלת ובבימוי. סעיפים 220-249 תואמים לגלריית הילד. סעיפים 250-363 ממפים את האפיון המעודכן לפי מזהה יחידה ובדיקת קבלה. אפשר לחפש למשל T-28 או QA-06. הספירה כוללת גם הצעות ובדיקות קבלה.</p></div></header>
<main><nav aria-label="סינון לפי מצב"><button data-state="" aria-pressed="true"><strong>{len(rows)}</strong>הכול</button>{cards}</nav>
<div class="search">
<label>חיפוש חופשי<input id="query" type="search" placeholder="מספר סעיף, נושא או מקור"></label>
<label>תחום<select id="section"><option value="">כל התחומים</option>{options(g[0] for g in groups)}</select></label>
<label>מקור<select id="origin"><option value="">כל המקורות</option>{options(sorted(origins))}</select></label>
<button id="reset">ניקוי סינון</button></div>
<details id="fr"><summary>מפתח לפי סעיפי ה־SRS החתום</summary><div dir="ltr">{links}</div></details>
<div class="line"><span role="status" id="result"></span><div><button id="gaps" aria-pressed="false">רק פערים והחלטות</button><button id="fold">קיפול התחומים</button><button onclick="print()">הדפסה</button></div></div>
<p id="guide">סעיף קיים מעיד על מימוש הפעולה. סעיף חלקי מציין פער במימוש או בבדיקה. שאלות פתוחות מסומנות להחלטה. השימוש מוגבל לנתונים בדויים.</p>
<div id="empty" hidden>אין סעיפים שתואמים לסינון. נסו לנקות את המסננים או לחפש מילה אחרת.</div>
<div id="list">{content}</div><footer>המסמך פועל ללא רשת. לחיצה על מספר סעיף מסמנת אותו ויוצרת קישור ישיר בקובץ זה.</footer></main>
''' + r'''<script>
const el=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
const filters=all('nav button'), groups=all('#list details'), rows=all('article'), query=el('query'), domain=el('section'), origin=el('origin');
const clean=s=>s.toLowerCase().replace(/[״"'׳\u0591-\u05c7]/g,'').replace(/\s+/g,' ').trim();
const records=rows.map(row=>({row,text:clean(row.id.slice(1)+' '+row.textContent+' '+row.parentElement.querySelector('summary').firstChild.textContent),sources:row.dataset.source.split('|')}));
let state='',fr=null;
function update(){
 const terms=clean(query.value).split(' '),ids=fr?.dataset.ids.split(', ').map(Number);
 let total=0;
 filters.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.state===state)));
 el('gaps').setAttribute('aria-pressed',String(state==='gaps'));
 all('[data-fr]').forEach(b=>b.setAttribute('aria-pressed',String(fr===b)));
 for(const {row,text,sources} of records){
   const k=row.dataset.state;
   row.hidden=!!((state==='gaps'?!['1','2','3'].includes(k):state && state!==k) ||
    (domain.value && row.parentElement.querySelector('summary').firstChild.textContent.trim()!==domain.value) ||
    (origin.value && !sources.includes(origin.value)) || (ids && !ids.includes(Number(row.id.slice(1)))) || !terms.every(t=>text.includes(t)));
   if(!row.hidden)total++;
 }
 for(const g of groups){
  const n=g.querySelectorAll('article:not([hidden])').length;
  g.hidden=!n;g.open=true;g.querySelector('summary span').textContent=n;
 }
 el('fold').textContent='קיפול התחומים';
 el('empty').hidden=total!==0;
 el('result').textContent='מוצגים '+total+' מתוך '+rows.length+(fr?' · '+fr.dataset.fr:'');
}
function reset(){state='';fr=null;query.value=domain.value=origin.value='';update()}
el('reset').onclick=()=>{reset();query.focus()};
filters.forEach(b=>b.onclick=()=>{state=b.dataset.state; update()});
el('gaps').onclick=()=>{state=state==='gaps'?'':'gaps';update()};
all('[data-fr]').forEach(b=>b.onclick=()=>{const active=fr===b;reset();fr=active?null:b;update()});
query.oninput=domain.onchange=origin.onchange=update;
el('fold').onclick=()=>{
 const open=!groups.some(g=>g.open&&!g.hidden);
 groups.forEach(g=>g.open=open);el('fold').textContent=open?'קיפול התחומים':'פתיחת התחומים'
};
function locate(){const row=el(location.hash.slice(1));if(row?.tagName==='ARTICLE'){reset();row.scrollIntoView()}}
window.addEventListener('hashchange',locate);
window.addEventListener('beforeprint',()=>groups.forEach(g=>g.open=true));
update();locate();
</script></body></html>
'''
target = source.with_suffix('.html')
target.write_text(html, encoding='utf8')
assert target.read_text(encoding='utf8') == html
print(f'{len(rows)} requirements, {len(groups)} sections, {len(index)} SRS references verified')
