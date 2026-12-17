import { useEffect, useRef, useState } from 'react';
import type { Base } from './RoomKit';
import './session-panel.css';

const session = (action: string, fields: Record<string, unknown> = {}) => ({
  op: 'session',
  action,
  ...fields,
});
const modes = {
  free: 'שיחה חופשית',
  turn: 'לפי התור',
  actors: 'שחקנים על הבמה',
  staff: 'צוות בלבד',
  selected: 'בחירת דוברים',
};
const toggle = (values: string[], id: string) =>
  values.includes(id) ? values.filter((x) => x !== id) : [...values, id];

export function NetworkStatus({ quality }: { quality?: string }) {
  if (!quality) return null;
  const network: Record<string, string> = {
    excellent: 'החיבור מצוין',
    good: 'החיבור טוב',
    poor: 'החיבור חלש. אפשר לכבות וידאו ולהמשיך לשמוע.',
    lost: 'החיבור לשיחה אבד',
    unknown: 'בודקים את החיבור',
  };
  return <small role="status">{network[quality]}</small>;
}

export function Conversation({ r, send }: Base) {
  const t = r.tools;
  const [activityOnly, setLocal] = useState(!!t?.speechScoped);
  useEffect(() => {
    setLocal(!!t?.speechScoped);
  }, [r.director.phase, r.director.warmup, t?.speechScoped]);
  if (!t?.feedback || !t.speakers) return null;
  const f = t.feedback;
  const kids = r.people.filter((p) => !p.isHost && p.online);
  const policy = (mode: string, ids: string[] = []) =>
    send(session('speech', { mode, ids, activityOnly }));
  return (
    <>
      <h3>מי יכול לדבר?</h3>
      <p>הצוות יכול לדבר בכל מצב. כל אחד מפעיל את המיקרופון שלו בעצמו.</p>
      {r.director.phase !== 'open' && (
        <label className="dt-check">
          להחיל את הבחירה הבאה עד סוף הפעילות בלבד
          <input type="checkbox" checked={activityOnly} onChange={(e) => setLocal(e.target.checked)} />
        </label>
      )}
      <div className="dt-grid">
        {Object.entries(modes).map(([mode, title]) => (
          <button key={mode} aria-pressed={t.speech === mode} onClick={() => policy(mode, t.speakers)}>
            {title}
          </button>
        ))}
      </div>
      {t.speech === 'selected' &&
        kids.map((k) => (
          <label key={k.id} className="dt-check">
            <bdi>{k.name}</bdi>
            <input
              type="checkbox"
              checked={t.speakers!.includes(k.id)}
              onChange={() => policy('selected', toggle(t.speakers!, k.id))}
            />
          </label>
        ))}
      <label className="dt-check">
        החלפת שמות בכינויים ממוספרים אצל האחרים
        <input
          type="checkbox"
          checked={t.hideNames}
          onChange={() => send(session('names', { hidden: !t.hideNames }))}
        />
      </label>
      <h3>תגובות במפגש</h3>
      {(['enabled', 'actors', 'audience', 'sound'] as const).map(
        (key, i) =>
          (f.enabled || !i) && (
            <label className="dt-check" key={key}>
              {['לאפשר תגובות', 'שחקנים', 'קהל ומשתתפים במעגל', 'לאפשר צליל מחיאות כפיים'][i]}
              <input
                type="checkbox"
                checked={f[key]}
                onChange={() => send(session('feedback', { key, value: !f[key] }))}
              />
            </label>
          ),
      )}
      {f.enabled && (
        <>
          <button
            disabled={r.director.activityPaused || r.director.warmupPaused}
            onClick={() => send(session('react', { kind: 'group' }))}
          >
            מחיאות כפיים משותפות
          </button>
          <details>
            <summary>הגבלת תגובות אישית</summary>
            {kids.map((k) => (
              <label className="dt-check" key={k.id}>
                חסימה של <bdi>{k.name}</bdi>
                <input
                  type="checkbox"
                  checked={f.blocked.includes(k.id)}
                  onChange={() =>
                    send(session('feedback', { key: 'blocked', ids: toggle(f.blocked, k.id) }))
                  }
                />
              </label>
            ))}
          </details>
        </>
      )}
    </>
  );
}

const events: Record<string, string> = {
  open: 'מעגל פתיחה',
  checkin: 'סבב דופק',
  choose: 'בחירת פעילות חימום',
  stick: 'מקל דיבור בחימום',
  ball: 'משחק כדור',
  object: 'חפץ דמיוני',
  motion: 'תנועה והבעות',
  theatre: 'אלתור',
  stage: 'במה',
  sharing: 'שיתוף',
  mark: 'סימון הצוות',
  pause: 'השהיה',
};
const clock = (ms: number) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');

export function SummaryButton({ r, open, onClick }: Pick<Base, 'r'> & { open: boolean; onClick: () => void }) {
  const t = r.tools;
  if (!t || !r.isHost) return null;
  const current = t.facts?.timeline.at(-1);
  const label = t.summary === 'active' ? 'סיכום פעיל' : t.summary === 'asking' ? 'סיכום · ממתינים' : 'סיכום';
  return (
    <button type="button" className="session-toggle" aria-label={label} aria-expanded={open}
      aria-controls={open ? 'session-report' : undefined} onClick={onClick}>
      <span>{label}</span>
      {!t.summaryAvailable && <small>לא זמין כאן</small>}
      {current && <small>{events[current.event]} · {r.people.filter(p => p.online).length} במפגש</small>}
    </button>
  );
}

function Draft({ r, send }: Base) {
  const draft = r.tools?.draft;
  const [editing, set] = useState<{ body: string; version: number }>();
  const [pending, start] = useState(false);
  const [replace, confirm] = useState(false);
  useEffect(() => {
    start(false);
    confirm(false);
  }, [draft?.version]);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => start(false), 9500);
    return () => clearTimeout(timer);
  }, [pending]);
  async function generate() {
    if (draft?.source === 'edited' && !replace) {
      confirm(true);
      return;
    }
    start(true);
    if (!(await send({ op: 'draft', version: draft?.version ?? 0 }))) start(false);
    confirm(false);
  }
  return (
    <>
      <h3>טיוטה לצוות</h3>
      {draft && (
        <>
          <small>
            {draft.source === 'local'
              ? 'ניסוח מוגבל בעזרת מודל מקומי, לעיון הצוות'
              : draft.source === 'template'
                ? 'תבנית עובדתית ללא מודל שפה'
                : 'בעריכת הצוות'}{' '}
            · נכון לרגע ההפקה
          </small>
          <p dir="auto">{draft.body}</p>
          {editing ? (
            <>
              <label>
                עריכה זמנית ללא פרטים מזהים
                <textarea
                  rows={4}
                  maxLength={1200}
                  value={editing.body}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => set({ ...editing, body: e.target.value })}
                />
              </label>
              {editing.version !== draft.version && (
                <small role="status">הטיוטה השתנתה אצל המנחה השנייה. יש לסגור ולפתוח מחדש.</small>
              )}
              <button
                disabled={editing.version !== draft.version || !editing.body.trim()}
                onClick={async () => {
                  if (await send(session('editDraft', editing))) set(undefined);
                }}
              >
                עדכון זמני
              </button>
              <button onClick={() => set(undefined)}>ביטול עריכה</button>
            </>
          ) : (
            <button disabled={pending} onClick={() => set({ body: draft.body, version: draft.version })}>
              עריכת הטיוטה
            </button>
          )}
        </>
      )}
      {!editing && (
        <>
          <button onClick={generate} disabled={pending}>
            {pending
              ? 'בהכנה…'
              : replace
                ? 'להחליף את העריכה בטיוטה חדשה?'
                : draft
                  ? 'יצירה מחדש'
                  : 'הכנת טיוטה'}
          </button>
          {replace && <button onClick={() => confirm(false)}>שמירת העריכה הנוכחית</button>}
        </>
      )}
    </>
  );
}

export function TemporarySummary({ r, send, review = false }: Base & {review?: boolean}) {
  const t = r.tools;
  const [trial, setTrial] = useState(false);
  const [names, setNames] = useState(!t?.hideNames);
  const facts = t?.facts;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!facts) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [!!facts]);
  // Reopening this panel must include the time since the last server snapshot.
  const elapsed = facts ? Math.max(0, now - facts.observedAt) : 0;
  const current = facts?.timeline.at(-1);
  // A facilitator can refresh the web client before the local server restarts.
  const roster = facts?.roster ?? [...new Set(facts?.timeline.flatMap(item => item.present))];
  if (!t || !r.isHost) return null;
  if (!t.summaryAvailable)
    return <p>הסיכום לא זמין בשרת הזה. לא נאספים כאן נתונים לסיכום. אפשר לנסות את הכלי בהדגמה המקומית עם נתונים בדויים.</p>;
  const byAlias = new Map(r.people.filter(p => p.summaryAlias).map(p => [p.summaryAlias, p.name]));
  if (t.summary === 'off')
    return (
      <>
        <p>
          הצוות יוכל לראות את שמות התצוגה ברשימת המשתתפים, מי קיבל תור וכמה זמן נמשכה כל פעילות. הסיכום יימחק בכיבוי או בסיום המפגש.
        </p>
        <p>כשיש שמע, הצוות יראה גם אומדן זמן דיבור. אין הקלטה, תמלול או ניתוח רגשות. הסיכום אינו נשמר בחשבון.</p>
        <label className="dt-check">
          המפגש מיועד לבדיקה עם נתונים בדויים בלבד
          <input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} />
        </label>
        <button
          disabled={!trial}
          className="primary"
          onClick={() => {
            setTrial(false);
            void send(session('summary', { synthetic: true }));
          }}
        >
          {r.people.some((p) => !p.isHost && !p.simulated)
            ? 'בקשת הסכמה מהקבוצה'
            : 'הפעלת סיכום להתנסות'}
        </button>
      </>
    );
  return (
    <>
      {t.summary === 'asking' && (
        <p role="status">ממתינים להסכמה של כל המשתתפים. האיסוף עוד לא התחיל.</p>
      )}
      {facts && (
        <>
          <section className="session-report" aria-label="מהלך המפגש">
            <div className="session-current">
              <strong>סיכום חי לצוות</strong>
              <time dir="ltr">{clock(facts.observedAt - facts.since + elapsed)}</time>
            </div>
            <small>{facts.demoEventsOnly ? 'מתחילת ההדגמה' : 'מרגע ההסכמה של כולם'} · ללא הקלטה או תמלול</small>
            {t.liveSummary && !review && (
              <div className="session-live-summary">
                <small>{t.liveSummary.local ? 'ניסוח חי בעזרת מודל מקומי' : 'נתוני המפגש בתבנית קבועה'}</small>
                <p>{t.liveSummary.body}</p>
              </div>
            )}
            <h3>מי השתתף</h3>
            {byAlias.size > 0 && <label className="dt-check">
              הצגת שמות החדר ברשימה
              <input type="checkbox" checked={names} onChange={event => setNames(event.target.checked)} />
            </label>}
            <ul className="session-roster">
              {roster.map(alias => (
                <li key={alias}>
                  {names && byAlias.has(alias) && <bdi>{byAlias.get(alias)}</bdi>}
                  <span>{alias}</span>
                </li>
              ))}
            </ul>
            <h3>מה עשינו ומתי</h3>
            {facts.omitted > 0 && <small>מוצגים 60 המקטעים האחרונים. הסכומים כוללים את כל המקטעים.</small>}
            <ol className="session-history">
              {facts.timeline.map((item, i) => (
                <li key={facts.omitted + i} aria-current={item === current ? 'step' : undefined}>
                  <div>
                    <time dir="ltr">{clock(item.at)}</time>
                    <strong>{events[item.event]}</strong>
                    <span>משך <bdi dir="ltr">{clock(item.ms + (item === current ? elapsed : 0))}</bdi></span>
                  </div>
                  {item === current && <small>עכשיו</small>}
                  {item.present.length > 0 && item.present.length !== roster.length &&
                    <small>נכחו במקטע · {item.present.join(', ')}</small>}
                  {item.involved.length > 0 &&
                    <small>קיבלו תור, היו במרכז או על הבמה · {item.involved.join(', ')}</small>}
                </li>
              ))}
            </ol>
            <h3>זמן דיבור משוער</h3>
            {Object.keys(facts.speechMs).length ? <>
              <dl className="session-facts session-speech">
                {roster.map(alias => {
                  const ms = facts.speechMs[alias];
                  return <div key={alias}><dt>{alias}</dt><dd>{!ms ? 'אין נתון' : ms < 1000 ? '< 0:01' : clock(ms)}</dd></div>;
                })}
              </dl>
              <small>לפי זיהוי קול בערך פעם בשנייה. רעש או דיבור חופף עלולים להשפיע על האומדן.</small>
            </> : <small>{facts.demoEventsOnly ? 'בהדגמה עם דמויות מדומות אין מדידת דיבור.' : 'עדיין אין נתוני קול. זמן דיבור אינו מחושב לפי התורות.'}</small>}
          </section>
          {review && <Draft r={r} send={send} />}
          <button onClick={() => send(session('mark'))}>סימון רגע בציר הזמן</button>
          {facts.marks.length > 0 && (
            <p>סימוני הצוות · <bdi dir="ltr">{facts.marks.map(clock).join(', ')}</bdi></p>
          )}
          <h3>סך הפעילות ללא הפסקות</h3>
          <dl className="session-facts">
            {Object.entries(facts.durations).map(([k, ms]) => (
              <div key={k}>
                <dt>{events[k]}</dt>
                <dd>{clock(ms + (facts.running === k ? elapsed : 0))}</dd>
              </div>
            ))}
            <div>
              <dt>מסירות</dt>
              <dd>{facts.passes}</dd>
            </div>
            <div>
              <dt>העברות תור</dt>
              <dd>{facts.turns}</dd>
            </div>
            <div>
              <dt>חילופי תפקידים</dt>
              <dd>{facts.swaps}</dd>
            </div>
            <div>
              <dt>ניתוקים</dt>
              <dd>{facts.outages}</dd>
            </div>
          </dl>
          {!review && <p>בסיום המפגש אפשר לעיין בטיוטה ולערוך אותה לפני הסגירה.</p>}
        </>
      )}
      <button className="dt-danger" onClick={() => send(session('stopSummary'))}>
        {facts ? 'כיבוי ומחיקת הסיכום' : 'ביטול הבקשה'}
      </button>
    </>
  );
}

export function ChildNotice({ r, send }: Base) {
  const t = r.tools;
  if (!t) return null;
  return (
    <>
      {t.speech !== 'free' && (
        <small role="status">
          {modes[t.speech]} · {t.canSpeak ? 'אפשר לפתוח מיקרופון' : 'כרגע מקשיבים'}
        </small>
      )}
      {t.summary !== 'off' && (
        <div className="session-notice">
          {t.summary === 'asking' && !t.consented ? (
            <>
              <span>
                רק המנחים יראו בסיכום את השם שבחרת לחדר, באילו משחקים השתתפת ומתי קיבלת תור. נספור גם מסירות
                וזמני משחק, ונעריך כמה זמן כל אחד דיבר. בלי הקלטה. אפשר לעצור בכל רגע והכול יימחק בסוף. זה בסדר מבחינתך?
              </span>
              <button onClick={() => send(session('consent', { value: true }))}>כן</button>
              <button onClick={() => send(session('stopSummary'))}>לא תודה</button>
            </>
          ) : (
            <>
              <span>
                {t.summary === 'active' ? 'סיכום זמני פעיל בלי הקלטה' : 'מחכים להסכמה של כולם'}
              </span>
              <button onClick={() => send(session('stopSummary'))}>הפסקת הסיכום</button>
            </>
          )}
        </div>
      )}
    </>
  );
}

// A short, quiet burst synthesized locally. Opt-in playback never publishes a track.
function applause(ctx: AudioContext) {
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.62), ctx.sampleRate);
  const samples = buf.getChannelData(0);
  for (let i = 0; i < 11; i++) {
    const start = Math.round((0.045 * i + Math.random() * 0.04) * ctx.sampleRate);
    for (let j = 0; j < ctx.sampleRate * 0.085; j++)
      samples[start + j] += 0.048 * (Math.random() * 2 - 1) * Math.exp(-j / (ctx.sampleRate * 0.018));
  }
  const source = ctx.createBufferSource();
  source.buffer = buf;
  source.connect(ctx.destination);
  source.start();
}

export function FeedbackBar({ r, send }: Base) {
  const t = r.tools;
  const [open, expand] = useState(false);
  const [sound, listen] = useState(false);
  const [visible, setVisible] = useState<NonNullable<typeof t>['effects']>([]);
  const ctx = useRef<AudioContext | null>(null);
  const last = useRef('');
  const played = useRef(0);
  const enabled = t?.sound && sound;
  const paused = r.director.activityPaused || r.director.warmupPaused;
  useEffect(
    () => () => {
      void ctx.current?.close();
    },
    [],
  );
  useEffect(() => {
    if (!enabled || paused) {
      void ctx.current?.close();
      ctx.current = null;
      listen(false);
    }
  }, [enabled, paused]);
  useEffect(() => {
    const effects = t?.effects ?? [];
    const latest = effects.at(-1);
    setVisible(effects);
    if (!latest) return;
    if (
      last.current !== latest.id &&
      enabled &&
      ctx.current &&
      !paused &&
      ['clap', 'group'].includes(latest.kind) &&
      Date.now() - played.current > 1500
    ) {
      applause(ctx.current);
      played.current = Date.now();
    }
    last.current = latest.id;
    const timers = effects.map((e) =>
      setTimeout(() => setVisible((old) => old.filter((v) => v.id !== e.id)), e.ms),
    );
    return () => timers.forEach(clearTimeout);
  }, [t?.effects, enabled, paused]);
  if (!t || paused) return null;
  const icons = { clap: '👏', heart: '💜', support: '🙌', group: '👏 👏 👏' };
  return (
    <div className="session-feedback">
      <div role="status">
        {visible.map((e) => (
          <span key={e.id}>
            {icons[e.kind]}
            {e.kind === 'group' && ' מהצוות'}
          </span>
        ))}
      </div>
      {(t.reactions || t.sound) && (
        <button aria-label="תגובות" aria-expanded={open} onClick={() => expand(!open)}>
          👏
        </button>
      )}
      {open && (t.reactions || t.sound) && (
        <div className="session-pop">
          {t.reactions &&
            (['clap', 'heart', 'support'] as const).map((kind, i) => (
              <button
                key={kind}
                aria-label={['מחיאות כפיים', 'לב', 'תמיכה'][i]}
                onClick={() => {
                  expand(false);
                  void send(session('react', { kind }));
                }}
              >
                {icons[kind]}
              </button>
            ))}
          {t.sound && (
            <button
              aria-pressed={sound}
              onClick={() => {
                if (!sound) {
                  ctx.current ??= new AudioContext();
                  void ctx.current.resume();
                }
                listen(!sound);
              }}
            >
              {sound ? 'כיבוי צליל' : 'הפעלת צליל'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
