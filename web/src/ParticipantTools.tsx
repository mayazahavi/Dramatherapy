import { useState } from 'react'
import { type Snapshot, type useRoom } from './room'
import { can, direct, type Permission } from './director'
import { CreativePanel } from './CreativePanel'
import { WorkshopPanel } from './Workshop'

type Props = {
  r: Snapshot
  send: ReturnType<typeof useRoom>['command']
  toggleCamera: () => void
  toggleMicrophone: () => void
  camera: boolean
  microphone: boolean
  connected: boolean
}
const poses = {
  neutral: 'עמידה',
  wave: 'נפנוף',
  handsUp: 'ידיים למעלה',
  sit: 'ישיבה',
  walk: 'הליכה',
  bow: 'קידה',
  dance: 'ריקוד',
}
const creative = [
  ['props', 'props', 'אביזרים'],
  ['drawing', 'draw', 'ציור'],
  ['background', 'background', 'רקע'],
] as const

function AskDevice({ r, send, toggleCamera, toggleMicrophone, camera, microphone, connected }: Props) {
  const request = r.director.avRequest
  const [answered, setAnswered] = useState<number | null>(null)
  if (!request || answered === request.at) return null
  const isCamera = request.device === 'camera'
  const same = (isCamera ? camera : microphone) === request.on
  const device = isCamera ? 'המצלמה' : 'המיקרופון'
  const verb = request.on ? 'להפעיל' : 'לכבות'
  function respond(accept: boolean) {
    if (!request) return
    setAnswered(request.at)
    if (accept && connected && !same) {
      if (isCamera) toggleCamera()
      else toggleMicrophone()
    }
    void send(direct('dismissAV'))
  }
  return (
    <section className="dt-block" aria-live="polite">
      <strong>
        המטפלת מבקשת {verb} את {device}
      </strong>
      {same ? <p>ההגדרה כבר מתאימה לבקשה.</p> : <p>הבחירה שלך. אפשר גם לסרב.</p>}
      <div className="dt-row">
        {!same && (
          <button className="primary" disabled={!connected} onClick={() => respond(true)}>
            {verb} את {device}
          </button>
        )}
        <button onClick={() => respond(false)}>{same ? 'סגירה' : 'לא עכשיו'}</button>
      </div>
    </section>
  )
}

function ChooseAssistants({ r, send }: Pick<Props, 'r' | 'send'>) {
  const d = r.director
  const [target, setTarget] = useState('')
  const [role, setRole] = useState('')
  const pending = d.roleInvites ?? []
  const choices = r.people.filter(
    (p) =>
      p.online &&
      !p.isHost &&
      p.id !== r.selfId &&
      p.id !== d.double?.id &&
      !pending.some((q) => q.id === p.id),
  )
  const chosen = choices.find((p) => p.id === target)
  const locked = d.activityPaused || !!d.swap
  return (
    <section className="dt-block" aria-label="בימוי הסצנה">
      <strong>בחירת שותפים לסיפור</strong>
      <p>אפשר להציע תפקיד חדש או שינוי תפקיד. מי שמקבל את ההצעה בוחר אם להסכים.</p>
      {!locked && choices.length > 0 && (
        <form
          className="dt-stack"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!chosen || !role.trim()) return
            if (await send(direct('inviteActor', { id: chosen.id, role: role.trim() }))) {
              setTarget('')
              setRole('')
            }
          }}
        >
          <label className="dt-label">
            למי להציע?
            <select
              value={chosen?.id ?? ''}
              onChange={(e) => {
                setTarget(e.target.value)
                setRole('')
              }}
            >
              <option value="">בחירת משתתף</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.role ? ' · ' + p.role : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="dt-label">
            התפקיד המוצע
            <input maxLength={48} value={role} onChange={(e) => setRole(e.target.value)} />
          </label>
          <button type="submit" className="primary" disabled={!chosen || !role.trim()}>
            שליחת הצעה
          </button>
        </form>
      )}
      {locked && <small>אפשר להציע תפקיד כשההפסקה או ההחלפה תסתיים.</small>}
      {!locked && !choices.length && !pending.length && <small>אין כרגע משתתפים זמינים להצעה.</small>}
      {pending.map((offer) => (
        <div className="dt-row" key={offer.ref}>
          <span>
            ממתינים לתשובה של <bdi>{r.people.find((p) => p.id === offer.id)?.name}</bdi> לתפקיד{' '}
            <bdi>{offer.role}</bdi>
          </span>
          <button onClick={() => void send(direct('cancelRole', { id: offer.id, ref: offer.ref }))}>
            ביטול ההצעה
          </button>
        </div>
      ))}
      {!locked && d.cast.length > 1 && (
        <>
          {can(d, r.selfId, 'move') && d.movement !== 'locked' && (
            <small>אפשר לגרור את השותפים על הבמה.</small>
          )}
          {(can(d, r.selfId, 'draw') || can(d, r.selfId, 'props')) && (
            <small>אפשר לעצב דמות של שותף רק אחרי שייתן אישור.</small>
          )}
        </>
      )}
    </section>
  )
}

export function ParticipantTools(props: Props) {
  const { r, send } = props
  const [partner, setPartner] = useState('')
  const [recipient, setRecipient] = useState('')
  const [selected, setSelected] = useState('')
  const [role, setRole] = useState('')
  const d = r.director,
    id = r.selfId,
    me = r.people.find((p) => p.id === id)
  if (!d || !me || r.isHost || !r.started || r.status !== 'active') return null
  const allowed = (key: Permission) => can(d, id, key)
  const act = (action: string, payload: Record<string, unknown> = {}) =>
    void send(direct(action, payload))
  const name = (who: string) => r.people.find((p) => p.id === who)?.name || 'משתתף שיצא'
  const mine = d.cast.find((a) => a.id === id)
  const others = d.cast.filter((a) => a.id !== id && r.people.some((p) => p.id === a.id && p.online))
  const target = others.find((a) => a.id === partner)?.id || others[0]?.id
  const active = r.people.filter((p) => p.online && p.id !== id)
  const next = active.some((p) => p.id === recipient) ? recipient : active[0]?.id
  const { swap, double } = d
  const prompting = swap && (swap.from === id || swap.to === id)
  const involved = double && (double.id === id || double.target === id || d.lead === id)
  const activeDouble = !!double?.accepted && double.approved
  const myBody = me.stage || (activeDouble && double?.id === id && double.body)
  const canMove = allowed('move') && d.movement !== 'locked' && !d.activityPaused && !d.warmupPaused
  const passing = d.phase === 'warmup' && (d.warmup === 'ball' || d.warmup === 'object')
  const round = d.phase === 'checkin' || d.phase === 'sharing'
  const play = !d.activityPaused && !d.warmupPaused
  const showPose = play && allowed('warmup') && (myBody || (d.phase === 'warmup' && !passing))
  const maySwap = !!mine && !swap && allowed('swap')
  const mayDouble = !mine && !double && allowed('double')
  const canAsk = !!target && !d.activityPaused && (maySwap || mayDouble)
  const tools = creative.filter(([, key]) => allowed(key) && (key !== 'draw' || myBody))
  const section = tools.find(([key]) => key === selected)?.[0]
  const label = d.warmup === 'ball' ? 'הכדור' : d.object || 'החפץ'
  const offer = d.roleInvites?.find((q) => q.id === id)
  const onBreak = d.pausedBy?.includes(id)
  const sharedArt = d.artConsent?.includes(id)
  const lead = d.lead === id
  return (
    <div className="dt-stack" aria-label="הפעולות שלי">
      <AskDevice {...props} />
      {mine && Array.isArray(d.pausedBy) && (
        <section className="dt-block" aria-label="השתתפות במשחק">
          <div className="dt-row">
            <button onClick={() => act('roleBreak', { value: !onBreak })}>
              {onBreak ? 'אפשר להמשיך מבחינתי' : 'אני רוצה הפסקה'}
            </button>
            <details>
              <summary>יציאה מהתפקיד</summary>
              <p>
                {lead ? 'הסצנה תסתיים לכולם. נשארים יחד בחדר.' : 'הדמות שלי תחזור לקהל ואשאר בחדר.'}
              </p>
              <button onClick={() => act('declineRole')}>{lead ? 'סיום הסצנה' : 'חזרה לקהל'}</button>
            </details>
          </div>
          {onBreak && <p role="status">המשחק נעצר. אפשר לסמן כשמתאים לך לחזור.</p>}
          {!lead && d.leadDirecting && allowed('role') && (
            <label className="dt-row">
              <input
                type="checkbox"
                checked={!!sharedArt}
                disabled={!sharedArt && !play}
                onChange={(e) => act('artConsent', { lead: d.lead, value: e.target.checked })}
              />
              <span>
                לאפשר ל<bdi>{name(d.lead)}</bdi> לצייר על הדמות שלי ולהוסיף לה אביזרים
              </span>
            </label>
          )}
        </section>
      )}
      {offer && (
        <section className="dt-block" key={offer.ref} aria-live="polite">
          <strong>
            הצעת תפקיד מאת <bdi>{name(d.lead)}</bdi>
          </strong>
          <p>
            {mine ? 'לשנות את התפקיד שלי ל' : 'להצטרף לסצנה בתפקיד '}
            <bdi>{offer.role}</bdi>?
          </p>
          <div className="dt-row">
            <button
              className="primary"
              disabled={!play}
              onClick={() => act('respondRole', { ref: offer.ref, value: true })}
            >
              {mine ? 'כן, לשנות' : 'כן, להצטרף'}
            </button>
            <button onClick={() => act('respondRole', { ref: offer.ref, value: false })}>
              לא עכשיו
            </button>
          </div>
        </section>
      )}
      {lead && d.leadDirecting && <ChooseAssistants r={r} send={send} />}
      {prompting && (
        <section key={swap.ref} className="dt-block" aria-live="polite">
          <strong>
            החלפת תפקידים עם <bdi>{name(swap.to === id ? swap.from : swap.to)}</bdi>
          </strong>
          {swap.to === id && !swap.accepted && !d.activityPaused ? (
            <>
              <p>רוצה לקבל את התפקיד ״{d.cast.find((a) => a.id === swap.from)?.role}״?</p>
              <button
                className="primary"
                disabled={!swap.ref}
                onClick={() => act('acceptSwap', { ref: swap.ref })}
              >
                כן, להחליף
              </button>
            </>
          ) : (
            <p>{swap.approved ? 'ממתינים להסכמה של הצד השני.' : 'ממתינים לאישור המטפלת.'}</p>
          )}
          <button disabled={!swap.ref} onClick={() => act('cancelSwap', { ref: swap.ref })}>
            {swap.to === id && !swap.accepted ? 'לא להחליף' : 'ביטול הבקשה'}
          </button>
        </section>
      )}
      {involved && (
        <section key={double.ref} className="dt-block" aria-live="polite">
          <strong>{activeDouble ? 'כפיל פעיל' : 'בקשה להצטרף ככפיל'}</strong>
          <p>
            <bdi>{name(double.id)}</bdi> לצד <bdi>{name(double.target)}</bdi>
          </p>
          {!activeDouble &&
            (!double.approved ? (
              <p>ממתינים לאישור המטפלת.</p>
            ) : d.lead === id && !d.activityPaused ? (
              <button
                className="primary"
                disabled={!double.ref}
                onClick={() => act('acceptDouble', { ref: double.ref })}
              >
                כן, אפשר להצטרף
              </button>
            ) : (
              <p>ממתינים להסכמה של מספר הסיפור.</p>
            ))}
          <button disabled={!double.ref} onClick={() => act('stopDouble', { ref: double.ref })}>
            {activeDouble ? 'סיום הכפיל' : d.lead === id ? 'לא לצרף' : 'ביטול הבקשה'}
          </button>
        </section>
      )}
      {d.activityPaused && !onBreak && <p role="status">המשחק בהפסקה. נמשיך כשהמטפלת תחדש אותו.</p>}
      {(round || d.phase === 'warmup') && (
        <section className="dt-block" aria-live="polite">
          {d.question && <strong>{d.question}</strong>}
          {d.instruction && <p>{d.instruction}</p>}
          {d.warmupPaused ? (
            <p>החימום בהפסקה.</p>
          ) : (
            d.turn && (
              <p>
                {d.turn === id
                  ? passing
                    ? label + ' אצלך'
                    : 'עכשיו תורך'
                  : (passing ? label + ' אצל ' : 'התור של ') + name(d.turn)}
              </p>
            )
          )}
          {play &&
            allowed('warmup') &&
            d.turn === id &&
            next &&
            (round || (passing && d.pass === 'free')) && (
              <>
                <label className="dt-label">
                  למי להעביר?
                  <select value={next} onChange={(e) => setRecipient(e.target.value)}>
                    {active.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="primary" onClick={() => act('turn', { id: next })}>
                  {passing ? (d.warmup === 'ball' ? 'מסירת הכדור' : 'העברת החפץ') : 'העברת התור'}
                </button>
              </>
            )}
        </section>
      )}
      {canMove && !d.stageOpen && (!d.centerId || d.centerId === id) && (
        <button onClick={() => act('center', { id: d.centerId === id ? '' : id })}>
          {d.centerId === id ? 'חזרה למקום שלי' : 'מעבר למרכז המעגל'}
        </button>
      )}
      {!mine && me.stage && (
        <button onClick={() => act('declineRole')}>
          {r.exercise ? 'יציאה מהתרגיל וחזרה לקהל' : 'חזרה לקהל'}
        </button>
      )}
      {!me.stage &&
        canMove &&
        allowed('role') &&
        d.stageOpen &&
        !r.exercise &&
        r.people.filter((p) => p.stage).length < 2 && (
          <button onClick={() => void send({ op: 'stage', id })}>עלייה לבמה</button>
        )}
      {canMove && d.movement === 'free' && d.centerId !== id && (
        <small>אפשר לגרור את הדמות שלך למקום אחר.</small>
      )}
      {mine && (
        <section className="dt-block">
          <strong>
            התפקיד שלי · <bdi>{mine.role}</bdi>
          </strong>
          {play && allowed('role') && !swap && (
            <details key={mine.role}>
              <summary>שינוי שם התפקיד</summary>
              <form
                className="dt-stack"
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (role.trim() && (await send(direct('role', { id, value: role.trim() }))))
                    setRole('')
                }}
              >
                <label className="dt-label">
                  שם חדש לתפקיד
                  <input value={role} maxLength={48} onChange={(e) => setRole(e.target.value)} />
                </label>
                <button type="submit" disabled={!role.trim()}>
                  שמירת התפקיד
                </button>
              </form>
            </details>
          )}
        </section>
      )}
      {canAsk && (
        <section className="dt-block">
          <label className="dt-label">
            {maySwap ? 'עם מי להחליף תפקיד?' : 'למי להצטרף ככפיל?'}
            <select value={target} onChange={(e) => setPartner(e.target.value)}>
              {others.map((q) => (
                <option key={q.id} value={q.id}>
                  {name(q.id)} · {q.role}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() =>
              maySwap
                ? act('swap', { from: id, to: target })
                : act('double', { id, target, body: true })
            }
          >
            {maySwap ? 'בקשת החלפת תפקידים' : 'בקשה להצטרף ככפיל'}
          </button>
        </section>
      )}
      {play && r.exercise && me.stage && allowed('size') && (
        <label className="dt-label">
          גודל הגוף שלי
          <select
            value={me.size}
            onChange={(e) => void send({ op: 'size', id, value: Number(e.target.value) })}
          >
            {[0.75, 1, 1.25, 1.5].map((v, i) => (
              <option key={v} value={v}>
                {['קטן', 'רגיל', 'גדול', 'גדול מאוד'][i]} · {Math.round(v * 100)}%
              </option>
            ))}
          </select>
        </label>
      )}
      {showPose && (
        <label className="dt-label">
          התנועה שלי
          <select
            value={d.poses[id] ?? ''}
            onChange={(e) => act('pose', { id, value: e.target.value })}
          >
            <option value="">ללא תנועה</option>
            {Object.entries(poses).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      {d.stageOpen && play && tools.length > 0 && (
        <>
          <div className="dt-row">
            {tools.map(([key, , title]) => (
              <button
                key={key}
                aria-pressed={key === section}
                onClick={() => setSelected(key === section ? '' : key)}
              >
                {title}
              </button>
            ))}
          </div>
          {section && <CreativePanel key={section} room={r} send={send} section={section} />}
        </>
      )}
      {r.workshop?.enabled && !d.cast.length && play && <WorkshopPanel room={r} send={send} />}
    </div>
  )
}
