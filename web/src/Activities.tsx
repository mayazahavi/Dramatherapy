import { BodySize } from './BodySize';
import { useEffect, useState } from 'react';
import { nextBallRecipient } from './ballPass';
import { can, direct, faceChoices, type Role, type Warmup } from './director';
import { active, getName, Pick, Requests, type Panels, type Base } from './RoomKit';
import { sceneNames, Icon, colorNumber } from './Art';
import { Glyph } from './Glyph';
import { Portrait } from './Portrait';
import type { Person, Scene } from './room';
export const poses: Record<string, string> = {
  neutral: 'תנוחה רגילה',
  wave: 'נפנוף',
  handsUp: 'הרמת ידיים',
  sit: 'ישיבה',
  walk: 'הליכה',
  bow: 'קידה',
  dance: 'ריקוד',
};
const warmups: Record<Warmup, string> = {
  ball: 'משחק כדור',
  object: 'העברת חפץ דמיוני',
  theatre: 'תרגילי תיאטרון',
  motion: 'תנועה והבעות',
};
const exercises = {
  theatre: [
    'פתחת דלת ומצאת משהו מפתיע. מה קרה?',
    'שחקו דמות שמחכה לאוטובוס בגשם',
    'הציגו בלי מילים מה מסתתר בקופסה',
  ],
  motion: ['נעשה תנועה וכולם יחזרו אחרינו', 'ננוע כמו הרוח ואז נעצור', 'נחקה הבעת פנים יחד'],
};
export function Round({ r, send, sharing }: Base & { sharing: boolean }) {
  const d = r.director,
    items = active(r),
    i = items.findIndex((p) => p.id === d.turn),
    phase = sharing ? 'sharing' : 'checkin';
  const prompts = sharing
    ? ['מה אני לוקח מהמפגש?', 'מה נגע בי בסיפור?', 'איך אני מרגיש עכשיו?']
    : ['איך הגעתי היום למפגש?', 'איזו תחושה הבאתי איתי?', 'אם הייתי צבע, איזה צבע הייתי היום?'];
  const [q, set] = useState((d.phase === phase && d.question) || prompts[0]);
  const turn = (id: string) => send(direct('turn', { id }));
  const step = (n: number) => turn(items[i < 0 ? 0 : (i + n + items.length) % items.length].id);
  async function begin() {
    if (d.phase === phase) await send(direct('question', { value: q }));
    else await send(direct('phase', { value: phase, first: items[0]?.id, question: q }));
  }
  return (
    <>
      <p>
        {sharing
          ? 'שיתוף מחזיר את כולם למעגל ומסיר את הדמויות והתפאורה.'
          : 'אפשר לבחור שאלה או לכתוב אחת משלך. אפשר גם לדלג על תור.'}
      </p>
      <label className="dt-label">
        שאלה לבחירה
        <select value={prompts.includes(q) ? q : ''} onChange={(e) => set(e.target.value)}>
          {prompts.map((v) => (
            <option key={v}>{v}</option>
          ))}
          <option value="">שאלה משלי</option>
        </select>
      </label>
      <textarea
        aria-label="שאלת הסבב"
        value={q}
        maxLength={240}
        rows={2}
        onChange={(e) => set(e.target.value)}
      />
      <button className="primary" onClick={begin}>
        {d.phase !== phase ? (sharing ? 'מעבר לשיתוף' : 'התחלת סבב') : 'הצגת השאלה לכולם'}
      </button>
      {d.phase === phase && (
        <>
          <label className="dt-check">
            בחירת צבע בסבב
            <input
              type="checkbox"
              checked={!!d.expressionEnabled}
              onChange={(e) => send(direct('allowExpression', { value: e.target.checked }))}
            />
          </label>
          <small>אפשר להעביר את התור בלחיצה על פנים במעגל.</small>
          {d.question && <button onClick={() => send(direct('questionHidden', { value: !d.questionHidden }))}>
            {d.questionHidden ? 'החזרת השאלה' : 'הסתרת השאלה'}
          </button>}
          {d.skipId && <p role="status">{getName(r, d.skipId)} ביקש לדלג על התור</p>}
          {items.length > 0 && (
            <>
              <Pick
                title={i < 0 ? 'שיתוף חופשי' : 'בתור עכשיו · ' + (i + 1) + ' מתוך ' + items.length}
                people={items}
                value={d.turn}
                change={turn}
                empty="ללא סדר קבוע"
              />
              <div className="dt-row">
                <button onClick={() => step(-1)}>הקודם</button>
                <button onClick={() => step(1)}>דילוג</button>
                <button onClick={() => step(1)}>הבא בתור</button>
              </div>
              <button onClick={() => turn('')}>שיתוף חופשי</button>
            </>
          )}
          <button onClick={() => send(direct('circle'))}>{sharing ? 'סיום השיתוף' : 'סיום הסבב'}</button>
        </>
      )}
    </>
  );
}
export function startWarmup({ r, send }: Base, value: Warmup) {
  const people = active(r).filter(p => can(r.director, p.id, 'warmup'));
  const first = value === 'ball' || value === 'object'
    ? (people.find(p => !p.simulated) ?? people[0])?.id : undefined;
  return send(direct('warmup', { value, first, object: value === 'object' ? 'כוכב' : '' }));
}
export function WarmupPanel({ r, send }: Base) {
  const d = r.director,
    people = active(r).filter((p) => can(d, p.id, 'warmup')),
    motion = d.warmup === 'motion',
    theatre = d.warmup === 'theatre',
    moving = motion || theatre,
    prompts = motion ? exercises.motion : theatre ? exercises.theatre : undefined;
  const [pick, setPick] = useState(''),
    [instruction, write] = useState(d.instruction),
    [pose, setPose] = useState('handsUp'),
    [face, setFace] = useState('joy');
  const ball = d.warmup === 'ball';
  const recipients = moving ? people : people.filter(p => p.id !== d.turn &&
    (d.pass !== 'clockwise' || d.passTargets.includes(p.id)));
  if (!moving && d.includeHosts)
    recipients.push(...r.people.filter(p => p.online && p.isHost && d.passTargets.includes(p.id)));
  const selected = recipients.find(p => p.id === pick)?.id;
  const id = selected ?? (!moving
    ? (d.includeHosts ? d.passTargets[0] ?? '' : nextBallRecipient(r.people, d.turn, id => can(d, id, 'warmup')))
    : (people.find(p => p.id !== d.turn) ?? people[0])?.id ?? '');
  // A child or the second facilitator may have advanced the turn.
  useEffect(() => {
    if (!moving && pick && !selected) setPick('');
  }, [moving, pick, selected]);
  useEffect(() => {
    if (!moving) setPick('');
  }, [moving, d.turn]);
  async function choose(value: Warmup) {
    if (!(await startWarmup({ r, send }, value))) return;
    write('');
    setPick('');
    setPose('handsUp');
  }
  return (
    <>
      <div className="dt-grid">
        {(Object.keys(warmups) as Warmup[]).map((k) => (
          <button
            aria-pressed={d.phase === 'warmup' && d.warmup === k}
            key={k}
            onClick={() => choose(k)}
          >
            {warmups[k]}
          </button>
        ))}
      </div>
      {d.phase === 'warmup' && (
        <>
          {d.skipId && <p role="status">{getName(r,d.skipId)} ביקש לדלג</p>}
          {!prompts && !people.length && <p>לפעילות נדרש משתתף עם הרשאת חימום.</p>}
          {d.warmup === 'object' && (
            <label className="dt-label">
              החפץ שעובר
              <select disabled={d.warmupPaused || !!d.catchUntil}
                value={d.object}
                onChange={(e) => send(direct('object', { value: e.target.value }))}
              >
                {['כוכב', 'נוצה', 'מתנה', 'פרח', 'בועה', 'חפץ דמיוני'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          )}
          {prompts && (
            <>
              <p>{motion ? 'מדגימים תנועה או הבעה והקבוצה מחקה יחד.' : 'בוחרים שחקן להצגת סצנה קצרה באלתור. שאר הקבוצה צופה.'}</p>
              <label className="dt-label">
                בחירת תרגיל
                <select
                  value={prompts.includes(instruction) ? instruction : ''}
                  onChange={(e) => write(e.target.value)}
                >
                  <option value="">בחרו תרגיל או כתבו הנחיה</option>
                  {prompts.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <textarea
                aria-label="הנחיה לתרגיל"
                value={instruction}
                maxLength={240}
                onChange={(e) => write(e.target.value)}
              />
              <button onClick={() => send(direct('instruction', { value: instruction }))}>
                הצגת הנחיה
              </button>
            </>
          )}
          {theatre && people.length > 0 && (
            <>
              <Pick title="מי מציג את הסצנה?" people={people} value={id} change={setPick} />
              <button className="primary" disabled={d.warmupPaused} onClick={() => send(direct('turn', { id }))}>
                {d.turn ? 'העברת תור לשחקן' : 'התחלת האלתור'}
              </button>
              {d.turn && <strong>עכשיו מאלתרים: {getName(r, d.turn)}{d.improvPartner && ' יחד עם ' + getName(r,d.improvPartner)}</strong>}
              {d.improvPartner || d.improvInvite ? (
                <button onClick={() => send(direct('improvStop'))}>
                  {d.improvPartner ? 'חזרה לאלתור יחיד' : 'ביטול ההזמנה של ' + getName(r,d.improvInvite!.id)}
                </button>
              ) : d.turn && people.length > 1 && <details>
                <summary>הזמנת משתתף נוסף לאלתור</summary>
                {people.filter(p => p.id !== d.turn).map(p =>
                  <button key={p.id} disabled={d.warmupPaused}
                    onClick={() => send(direct('improvInvite',{id:p.id,lead:d.turn}))}>הזמנה של {p.name}</button>)}
              </details>}
            </>
          )}
          {motion && (
            <>
              <label className="dt-label">
                תנועה לחיקוי
                <select value={pose} onChange={(e) => setPose(e.target.value)}>
                  {Object.entries(poses).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                </select>
              </label>
              <button className="primary" disabled={d.warmupPaused}
                onClick={() => send(direct('groupPose', { value: pose }))}>הפעלת תנועה</button>
              <label className="dt-label">
                הבעת פנים לחיקוי
                <select value={face} onChange={(e) => setFace(e.target.value)}>
                  {Object.entries(faceChoices).map(([v, item]) => <option key={v} value={v}>{item.label}</option>)}
                </select>
              </label>
              <button disabled={d.warmupPaused} onClick={() => send(direct('motionFace', { value: face }))}>
                הצגת הבעה לכולם
              </button>
              <button disabled={d.warmupPaused} onClick={async () => {
                if (await send(direct('groupPose', { value: 'neutral' }))) await send(direct('motionFace', { value: '' }));
              }}>איפוס תנועה והבעה</button>
            </>
          )}
          {!moving && people.length > 0 && (
            <>
              {recipients.length > 0 && (
                <Pick
                  title={d.turn ? 'למי להעביר?' : 'משתתף ראשון'}
                  people={recipients}
                  value={id}
                  change={setPick}
                />
              )}
              {d.turn && <strong>עכשיו אצל {getName(r, d.turn)}</strong>}
              <small>
                {d.catchUntil ? 'ממתינים לתפיסה. אפשר ללחוץ על החפץ או להמתין רגע.' :
                  d.pass === 'clockwise' ? 'המסירה עוברת לבא בתור בכיוון השעון.' : ball
                  ? !id
                    ? 'ממתינים לעוד משתתף עם הרשאת חימום.'
                    : 'הכדור עובר עם כיוון השעון. אפשר לבחור שם אחר למסירה אחת.'
                  : d.pass === 'guided'
                  ? 'רק את בוחרת למי להעביר. כדי שהילדים ימסרו בעצמם, בחרי ״בחירה חופשית״.'
                  : people.some((p) => p.id === d.turn && p.simulated)
                    ? 'זו דמות להדגמה. העבירי את התור למשתתף שנכנס מהקישור.'
                    : 'מי שקיבל בוחר למי למסור. אפשר גם להעביר מכאן.'}
              </small>
              <button
                className="primary"
                disabled={d.warmupPaused || !!d.catchUntil || !id}
                onClick={async () => {
                  if (await send(direct('turn', { id }))) setPick('');
                }}
              >
                {d.warmup === 'ball' ? 'מסירת הכדור' : 'העברת החפץ'}
              </button>
              <label className="dt-label">
                סדר העברה
                <select
                  value={d.pass}
                  onChange={(e) => send(direct('pass', { value: e.target.value }))}
                >
                  <option value="guided">בהנחיית המטפלת</option>
                  <option value="free">בחירה חופשית</option>
                  <option value="clockwise">רק עם כיוון השעון</option>
                </select>
              </label>
              <details><summary>אפשרויות מסירה</summary>
                <label className="dt-check">לכלול מנחים בסבב
                  <input type="checkbox" checked={d.includeHosts}
                    onChange={e => send(direct('pass', {value:d.pass, includeHosts:e.target.checked}))} />
                </label>
                <label className="dt-check">תפיסה בלחיצה או אוטומטית אחרי 4 שניות
                  <input type="checkbox" checked={d.catchEnabled}
                    onChange={e => send(direct('pass', {value:d.pass, catchEnabled:e.target.checked}))} />
                </label>
              </details>
            </>
          )}
          <button onClick={() => send(direct('warmupPaused', { value: !d.warmupPaused }))}>
            {d.warmupPaused ? 'המשך הפעילות' : 'השהיית הפעילות'}
          </button>
          <div className="dt-row">
            <button onClick={() => send(direct('resetWarmup'))}>איפוס</button>
            <button onClick={() => send(direct('circle'))}>סיום החימום</button>
          </div>
        </>
      )}
    </>
  );
}
export function Space({ r, send, go, layout }: Panels) {
  const d = r.director,
    [who, set] = useState(''),
    attached = d.double?.approved && d.double.accepted ? d.double.id : r.workshop?.double,
    kids = active(r).filter((p) => p.id !== attached),
    id = kids.find((p) => p.id === who)?.id || kids[0]?.id || '';
  function move(dx: number, dy: number) {
    const pos = layout.current[id] ?? d.positions[id];
    if (!pos) return;
    return send(
      direct('position', {
        id,
        x: Math.max(0, Math.min(100, pos[0] + dx)),
        y: Math.max(0, Math.min(100, pos[1] + dy)),
      }),
    );
  }
  return (
    <>
      <label className="dt-label">
        מצב תנועה
        <select value={d.movement} onChange={(e) => send(direct('movement', { value: e.target.value }))}>
          <option value="locked">נעולה</option>
          <option value="guided">מודרכת</option>
          <option value="free">חופשית בגבולות המרחב</option>
        </select>
      </label>
      <label className="dt-check">
        לאפשר תנועה לקבוצה
        <input
          type="checkbox"
          checked={d.permissions.move}
          onChange={(e) => send(direct('permission', { key: 'move', value: e.target.checked }))}
        />
      </label>
      <p>אפשר לגרור דמות על הבמה בעכבר או במגע. כשהעיפרון פעיל, מסיימים לצייר לפני הגרירה.</p>
      {id && (
        <>
          <Pick title="מיקום משתתף" people={kids} value={id} change={set} />
          <button onClick={() => go('permissions', id)}>הרשאות אישיות</button>
          {!d.stageOpen && (
            <button onClick={() => send(direct('center', { id: d.centerId === id ? '' : id }))}>
              {d.centerId === id ? 'החזרה למקום' : 'העברה למרכז'}
            </button>
          )}
          <div className="dt-grid">
            {(
              [
                ['ימינה', 8, 0],
                ['שמאלה', -8, 0],
                ['למעלה', 0, -8],
                ['למטה', 0, 8],
              ] as const
            ).map(([name, dx, dy]) => (
              <button key={name} onClick={() => move(dx, dy)}>
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      <button onClick={() => send(direct('resetPositions'))}>איפוס מיקומים</button>
      <button
        className="primary"
        onClick={() => send(direct(d.stageOpen ? 'circle' : 'stageOpen', { value: true }))}
      >
        {d.stageOpen ? 'החזרת כולם למעגל' : 'פתיחת במה'}
      </button>
    </>
  );
}
function EditRole({ entry, r, send, available }: Base & { entry: Role; available: Person[] }) {
  const [v, set] = useState(entry.role),
    d = r.director,
    offline = !r.people.find((p) => p.id === entry.id)?.online;
  const simulated = r.people.some(p => p.id === entry.id && p.simulated);
  return (
    <details className="dt-player" open={offline || undefined}>
      <summary aria-label={'פעולות עבור ' + getName(r, entry.id)}>
        <span className="dt-avatar" aria-hidden>
          {r.people.some((x) => x.id === entry.id && x.simulated) ? (
            <Portrait index={colorNumber(entry.id, r.people)} />
          ) : (
            getName(r, entry.id).slice(0, 1)
          )}
        </span>
        <span>
          <strong>
            <bdi>{getName(r, entry.id)}</bdi> · {entry.id === d.lead ? 'בעל הסיפור' : 'אגו מסייע'}
            {entry.id === d.lead && <Glyph name="crown" />}
          </strong>
          <small>
            <bdi>{entry.role}</bdi>
            {offline
              ? ' · מנותק'
              : d.pausedBy?.includes(entry.id)
                ? ' · בהפסקה'
                : d.artConsent?.includes(entry.id)
                  ? ' · אישור ליצירה'
                  : ''}
          </small>
        </span>
        <Glyph name="more" />
      </summary>
      <div className="dt-stack">
        {offline ? (
          <>
            <p>השחקן התנתק. אפשר להמתין לחזרה או לבחור מחליף.</p>
            {available.map((q) => (
              <button
                key={q.id}
                onClick={() => send(direct('replaceActor', { id: entry.id, next: q.id }))}
              >
                החלפה ב{q.name}
              </button>
            ))}
          </>
        ) : (
          <>
            <input
              aria-label={'תפקיד של ' + getName(r, entry.id)}
              value={v}
              onChange={(e) => set(e.target.value)}
              maxLength={48}
            />
            {v !== entry.role && (
              <button
                disabled={!v.trim() || d.activityPaused || !!d.swap || d.roleInvites.some(i => i.id === entry.id)}
                onClick={() => send(direct('offerRole', { id: entry.id, role: v }))}
              >
                {simulated ? 'שמירת תפקיד' : 'הצעת שינוי תפקיד'}
              </button>
            )}
          </>
        )}
        {entry.id !== d.lead && (
          <button onClick={() => send(direct('removeActor', { id: entry.id }))}>החזרה לקהל</button>
        )}
      </div>
    </details>
  );
}
export function Roles({ r, send, go, chosen }: Panels) {
  const d = r.director,
    kids = active(r)
      .filter((p) => can(d, p.id, 'role'))
      .sort(
        (a, b) => Number(b.id === chosen) - Number(a.id === chosen) || Number(b.stage) - Number(a.stage),
      );
  const [draft, set] = useState<Role[]>(() => kids.slice(0, 2).map((p) => ({ id: p.id, role: '' }))),
    [extra, setExtra] = useState(''),
    [role, edit] = useState(''),
    [scene, select] = useState<Scene | ''>(r.backdropId ? '' : r.scene);
  const cast = draft.filter((a) => kids.some((p) => p.id === a.id));
  const leadMissing = !!draft.length && cast[0]?.id !== draft[0].id;
  const available = kids.filter((p) => !d.cast.some((a) => a.id === p.id) && d.double?.id !== p.id && !d.roleInvites.some(i => i.id === p.id));
  const next = available.find((p) => p.id === extra)?.id || available[0]?.id;
  const [editing, toggleEdit] = useState(false);
  const waiting = d.pausedBy ?? [];
  const offline = d.cast.some((a) => !r.people.some((p) => p.id === a.id && p.online));
  if (d.cast.length)
    return (
      <>
        {d.activityPaused && (
          <p role="status" className="dt-hold">
            {waiting.length
              ? 'בהפסקה לבקשת ' +
                waiting.map((id) => getName(r, id)).join(' ו') +
                '. ממתינים לאישור חזרה.'
              : offline
                ? 'המשחק מושהה. אפשר להמתין לחזרת השחקן או להחליף אותו.'
                : 'הפעילות מושהית. השיחה נשארת פעילה.'}
          </p>
        )}
        <Requests r={r} send={send} />
        <details className="dt-act" open>
          <summary>
            <Icon name="people" />
            שחקנים על הבמה ({d.cast.length})<Glyph name="down" />
          </summary>
          {d.cast.map((a) => (
            <EditRole key={a.id + a.role} entry={a} r={r} send={send} available={available} />
          ))}
        </details>
        <details className="dt-act" open>
          <summary>
            <Icon name="tools" />
            שליטה בשחקנים
            <Glyph name="down" />
          </summary>
          <div className="dt-cues">
            <button aria-expanded={editing} onClick={() => toggleEdit(!editing)}>
              <Glyph name="edit" />
              שינוי תפקיד
            </button>
            <button disabled={d.activityPaused} onClick={() => go('size')}>
              <Glyph name="screen" />
              גודל הגוף
            </button>
            <button onClick={() => go('space')}>
              <Glyph name="move" />
              שינוי מיקום
            </button>
          </div>
          {editing && (
            <div className="dt-stack dt-edit-options">
              <small>של מי לשנות את התפקיד?</small>
              {d.cast.map((a, i) => (
                <button
                  key={a.id}
                  onClick={(event) => {
                    const card = event.currentTarget
                      .closest('.dt-detail')
                      ?.querySelectorAll<HTMLDetailsElement>('.dt-player')[i];
                    if (!card) return;
                    card.closest<HTMLDetailsElement>('.dt-act')!.open = true;
                    card.open = true;
                    card.querySelector('input')?.focus();
                    card.scrollIntoView({ block: 'nearest' });
                    toggleEdit(false);
                  }}
                >
                  <bdi>{getName(r, a.id)}</bdi> · <bdi>{a.role}</bdi>
                </button>
              ))}
            </div>
          )}
        </details>
        <details className="dt-act" open>
          <summary>
            <Glyph name="kit" />
            כלים טיפוליים
            <Glyph name="down" />
          </summary>
          <div className="dt-cues">
            <button disabled={d.activityPaused} aria-pressed={!!d.double} onClick={() => go('double')}>
              <Icon name="people" />
              {d.double ? 'ניהול כפיל' : 'הוספת כפיל'}
            </button>
            <button aria-pressed={d.chair.visible} onClick={() => go('chair')}>
              <Glyph name="chair" />
              כיסא ריק
            </button>
            <button disabled={d.cast.length < 2 || d.activityPaused} onClick={() => go('swap')}>
              <Icon name="swap" />
              חילופי תפקידים
            </button>
          </div>
        </details>
        <div className="dt-cues">
          <button onClick={() => go('background')}>
            <Icon name="picture" />
            תפאורה
          </button>
          <button onClick={() => go('props')}>
            <Glyph name="kit" />
            אביזרים
          </button>
          <button onClick={() => go('drawing')}>
            <Icon name="pencil" />
            ציור
          </button>
        </div>
        <label className="dt-check dt-direction">
          בימוי בידי בעל הסיפור
          <input
            type="checkbox"
            checked={!!d.leadDirecting}
            disabled={
              !d.leadDirecting &&
              (d.activityPaused ||
                !can(d, d.lead, 'role') ||
                !r.people.some((p) => p.id === d.lead && p.online))
            }
            onChange={(e) => send(direct('leadDirecting', { id: d.lead, value: e.target.checked }))}
          />
        </label>
        {d.leadDirecting && (
          <>
            <small>
              אפשר להציע תפקידים. תנועה, אביזרים וציור תלויים בהרשאות. יצירה על דמות של שחקן אחר דורשת גם
              את הסכמתו.
            </small>
            <label className="dt-check">אישור מראש להצעות תפקיד בסצנה הזו
              <input type="checkbox" checked={d.preapproveRoles} disabled={d.activityPaused}
                onChange={e => send(direct('preapproveRoles', {lead:d.lead, value:e.target.checked}))} />
            </label>
            <small>המשתתפים עדיין בוחרים אם להצטרף. כיבוי מבטל הצעות פתוחות של בעל הסיפור.</small>
            <button onClick={() => go('permissions', d.lead)}>הרשאות לבעל הסיפור</button>
          </>
        )}
        {next && !d.activityPaused && (
          <details>
            <summary>הוספת שחקן</summary>
            <div className="dt-stack">
              <Pick title="אגו מסייע נוסף" people={available} value={next} change={setExtra} />
              <input
                placeholder="תפקיד בסצנה"
                aria-label="תפקיד נוסף"
                value={role}
                maxLength={48}
                onChange={(e) => edit(e.target.value)}
              />
              <button
                disabled={!role.trim()}
                onClick={async () => {
                  if (await send(direct('offerRole', { id: next, role }))) edit('');
                }}
              >
                {available.find(p => p.id === next)?.simulated ? 'הוספה לבמה' : 'הצעה להצטרף לבמה'}
              </button>
            </div>
          </details>
        )}
        <button
          disabled={d.activityPaused && (!!waiting.length || offline)}
          onClick={() => send(direct('pauseActivity', { value: !d.activityPaused }))}
        >
          {d.activityPaused ? 'המשך הפעילות' : 'השהיית הפעילות'}
        </button>
        <h3>סיום המשחק</h3>
        <button onClick={() => send(direct('endActivity', { value: 'stage' }))}>
          סיום והשארת הבמה פתוחה
        </button>
        <button onClick={() => send(direct('endActivity', { value: 'circle' }))}>
          סיום וחזרה למעגל
        </button>
      </>
    );
  const unused = kids.filter((p) => !cast.some((a) => a.id === p.id));
  return (
    <>
      <p>בחרו את בעל הסיפור ואת השחקנים. התפקיד יכול להשתנות במהלך המשחק.</p>
      {!kids.length && <p>נדרש לפחות משתתף אחד עם הרשאה למשחק תפקידים.</p>}
      {leadMissing && (
        <div className="dt-block" role="status">
          <p>בעל הסיפור שנבחר אינו זמין. יש לבחור מחדש לפני תחילת המשחק.</p>
          <button onClick={() => set(kids.slice(0, 2).map((p) => ({ id: p.id, role: '' })))}>
            בחירה מחדש
          </button>
        </div>
      )}
      {!leadMissing &&
        cast.map((a, i) => (
          <div key={i} className="dt-block">
            <Pick
              title={i ? 'אגו מסייע ' + i : 'פרוטגוניסט · בעל הסיפור'}
              people={kids}
              value={a.id}
              change={(id) =>
                set(cast.map((q, j) => (j === i ? { ...q, id } : q.id === id ? { ...q, id: a.id } : q)))
              }
            />
            <input
              aria-label={'תפקיד בסצנה ' + (i + 1)}
              placeholder="שם התפקיד בסצנה"
              maxLength={48}
              value={a.role}
              onChange={(e) => set(cast.map((q, j) => (j === i ? { ...q, role: e.target.value } : q)))}
            />
            {i > 0 && <button onClick={() => set(cast.filter((_, j) => i !== j))}>הסרה מהמשחק</button>}
          </div>
        ))}
      {!leadMissing && unused.length > 0 && (
        <button onClick={() => set([...cast, { id: unused[0].id, role: '' }])}>
          {cast.length ? 'הוספת אגו מסייע' : 'בחירת בעל הסיפור'}
        </button>
      )}
      <label className="dt-label">
        תפאורה
        <select value={scene} onChange={(e) => select(e.target.value as Scene | '')}>
          {r.backdropId && <option value="">רקע מהתמונה שהועלתה</option>}
          {Object.entries(sceneNames).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <button
        className="primary"
        disabled={
          leadMissing ||
          !cast.length ||
          cast.some((a) => !a.role.trim() || !kids.some((p) => p.id === a.id))
        }
        onClick={async () => {
          if ((await send(direct('launch', { lead: cast[0].id, cast }))) && scene && (scene !== r.scene || r.backdropId))
            await send({ op: 'scene', value: scene });
        }}
      >
        התחלת משחק ופתיחת במה
      </button>
      <button onClick={() => go('menu')}>ביטול</button>
    </>
  );
}
export function CastTool({ r, send, go, kind }: Panels & { kind: 'size' | 'swap' | 'double' }) {
  const d = r.director,
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    actors = active(r).filter((p) => d.cast.some((q) => q.id === p.id)),
    audience = active(r).filter((p) => !p.stage && can(d, p.id, 'double')),
    candidates = kind === 'double' ? audience : actors,
    from = candidates.find((p) => p.id === a)?.id || candidates[0]?.id,
    partners = actors.filter((p) => p.id !== from),
    to = partners.find((p) => p.id === b)?.id || partners[0]?.id;
  if (!d.cast.length)
    return (
      <>
        <p>הכלי זמין במהלך משחק תפקידים.</p>
        <button onClick={() => go('roles')}>הגדרת משחק תפקידים</button>
      </>
    );
  if (d.activityPaused)
    return (
      <>
        <p>הפעילות מושהית.</p>
        <button onClick={() => go('roles')}>ניהול המשחק</button>
      </>
    );
  if (kind === 'size')
    return (
      <>
        <p>גודל הפנים נשאר קבוע. משתתפים מחוברים בוחרים את גודל הגוף בעצמם.</p>
        {actors.map((p) => (
          <div className="dt-block" key={p.id}>
            <strong>{p.name}</strong>
            <label className="dt-check">
              אפשר שינוי גודל
              <input
                type="checkbox"
                checked={can(d, p.id, 'size')}
                onChange={(e) =>
                  send(direct('permission', { id: p.id, key: 'size', value: e.target.checked }))
                }
              />
            </label>
            {p.simulated && (
              <BodySize person={p} send={send} />
            )}
          </div>
        ))}
        <button onClick={() => send(direct('resetSizes'))}>איפוס כל הגופים</button>
      </>
    );
  const double = kind === 'double',
    current = d.double;
  return (
    <>
      {double && (
        <label className="dt-check">
          לאפשר בקשות לכפיל
          <input
            type="checkbox"
            checked={d.permissions.double}
            onChange={(e) => send(direct('permission', { key: 'double', value: e.target.checked }))}
          />
        </label>
      )}
      {actors.map((p) => (
        <p key={p.id}>
          <b>{p.name}</b> · {p.role}
        </p>
      ))}
      <Requests r={r} send={send} />
      {double && current?.approved && current.accepted ? (
        <>
          <strong>
            {getName(r, current.id)} כפיל של {getName(r, current.target)}
          </strong>
          <label className="dt-check">
            הצגת גוף לכפיל
            <input
              type="checkbox"
              checked={current.body}
              onChange={(e) =>
                send(direct('doubleBody', { ref: d.double?.ref, value: e.target.checked }))
              }
            />
          </label>
          <button onClick={() => send(direct('stopDouble', { ref: d.double?.ref }))}>סיום הכפיל</button>
        </>
      ) : (
        !(double ? current : d.swap) &&
        (from && to ? (
          <>
            <Pick
              title={double ? 'בחירת כפיל' : 'שחקן ראשון'}
              people={candidates}
              value={from}
              change={setA}
            />
            <Pick title={double ? 'דמות מטרה' : 'שחקן שני'} people={partners} value={to} change={setB} />
            {double ? (
              <>
                <button
                  className="primary"
                  onClick={() => send(direct('double', { id: from, target: to, body: true }))}
                >
                  הוספת כפיל
                </button>
                {r.seeded && (
                  <button
                    onClick={() =>
                      send(direct('double', { id: from, target: to, body: true, asRequest: true }))
                    }
                  >
                    הדגמת בקשת כפיל
                  </button>
                )}
              </>
            ) : (
              <button
                className="primary"
                onClick={() => send(direct('swap', { from, to, asRequest: true }))}
              >
                בקשת החלפה
              </button>
            )}
          </>
        ) : (
          <p>{double ? 'צריך משתתף זמין בקהל עם הרשאת כפיל.' : 'יש לבחור לפחות שני שחקנים.'}</p>
        ))
      )}
      {!double && !d.swap && (
        <button onClick={() => send(direct('restoreRoles'))}>שחזור התפקידים המקוריים</button>
      )}
      <button onClick={() => go('roles')}>חזרה למשחק</button>
    </>
  );
}
