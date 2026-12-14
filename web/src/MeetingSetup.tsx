import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from './Art';
import { direct } from './director';
import {
  Admission,
  defaults,
  InvitationActions,
  meetingName,
  permissionItems,
  permissionSymbols,
  Popup,
  SymbolIcon,
  type Session,
  type Settings,
} from './FoyerParts';
import { Calendar } from './Operations';
import { Preflight } from './Preflight';
import { reminders } from './meetingTime';
import type { Snapshot } from './room';

function DurationHelp({ minutes }: { minutes: number }) {
  const times = reminders.filter(n => !minutes || minutes > n);
  return (
    <small id="duration-help">
      {times.length === 2 ? 'תזכורות 10 ו־5 דקות לפני הסיום.' :
        times.length === 1 ? 'תזכורת 5 דקות לפני הסיום.' : 'ללא תזכורות מראש.'}
      {' '}הסיום ידני.
    </small>
  );
}

export function DurationField({ minutes, change, demo }: {
  minutes: number; change: (value: number) => void; demo?: boolean;
}) {
  return (
    <div className="foyer-duration">
      <label>
        משך בדקות <small>(אופציונלי)</small>
        <input type="number" min="1" max="1440" step="1" dir="auto"
          placeholder="משך מתוכנן" aria-describedby="duration-help"
          value={minutes || ''} onChange={e => change(Number(e.target.value))} />
      </label>
      {demo && <DurationHelp minutes={minutes} />}
    </div>
  );
}

export type Screen = 'dashboard' | 'details' | 'permissions' | 'invitation' | 'equipment';

type Props = {
  session: Session;
  page: Screen;
  go: (page: Screen) => void;
  alias: string;
  setAlias: (value: string) => void;
  cancel: () => void;
};
const dateLabel = (r: Snapshot) =>
  r.director?.startsAt
    ? new Date(r.director.startsAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })
    : 'ללא מועד קבוע';

function Dashboard({ session: s, go, cancel }: Props) {
  const room = s.state;
  return (
    <section className="foyer-dashboard">
      <div className="foyer-dashboard-title">
        <h1>המפגשים שלי</h1>
      </div>
      {!room && (
        <button className="foyer-create" onClick={() => go('details')}>
          <SymbolIcon name="calendar" />
          <span>
            יצירת מפגש טיפולי חדש<small>מפגש אישי או קבוצתי</small>
          </span>
          <Icon name="plus" />
        </button>
      )}
      {!room && s.staff ?
        <div className="foyer-sheet"><h2>שלום, {s.staff.name}</h2>
          <Calendar s={s} staff={s.staff} opened={() => go('invitation')} />
        </div>
      : <div className="foyer-sheet foyer-list">
        <h2>
          <SymbolIcon name="calendar" />
          {room ? 'המפגש הבא' : 'מפגשים קרובים'}
        </h2>
        {room ? (
          <>
            <div className="foyer-meeting">
              <div>
                <h3>
                  <bdi>{meetingName(room)}</bdi>
                </h3>
                <p>{dateLabel(room)}</p>
                <small>
                  {room.mode === 'individual'
                    ? 'מפגש אישי'
                    : 'עד ' + room.director.capacity + ' מטופלים'}{' '}
                  · {room.director.hosts === 2 ? 'שתי מטפלות' : 'מטפלת אחת'}
                </small>
              </div>
              <span className="foyer-ready">מוכן להתחלה</span>
              <button className="foyer-primary" onClick={() => go('invitation')}>
                פתיחת מפגש
                <Icon name="left" />
              </button>
              <InvitationActions room={room} small />
            </div>
            <div className="foyer-row">
              <button className="foyer-quiet" onClick={() => go('details')}>
                עריכת המפגש
              </button>
              <button className="foyer-danger-text" onClick={cancel}>
                ביטול מפגש
              </button>
            </div>
            <Admission room={room} session={s} />
          </>
        ) : (
          <div className="foyer-empty">
            <SymbolIcon name="calendar" />
            <p>עדיין אין מפגשים מתוכננים.</p>
          </div>
        )}
      </div>}
    </section>
  );
}
function Details({
  value: v,
  update,
  alias,
  setAlias,
  submit,
  back,
  paired,
  managed,
}: {
  value: Settings;
  update: (v: Settings) => void;
  alias: string;
  setAlias: (v: string) => void;
  submit: (e: FormEvent) => void;
  back: () => void;
  paired: boolean;
  managed: boolean;
}) {
  const [schedule, setSchedule] = useState(Boolean(v.startsAt));
  const personal = v.mode === 'individual',
    max = 10 - v.hosts;
  return (
    <form onSubmit={submit} className="foyer-details">
      <fieldset>
        <legend>סוג המפגש</legend>
        <div className="foyer-pair">
          {(['individual', 'group'] as const).map((mode, i) => (
            <button
              type="button"
              key={mode}
              aria-pressed={v.mode === mode}
              onClick={() =>
                update({
                  ...v,
                  mode,
                  capacity: i === 0 ? 1 : Math.max(2, v.capacity === 1 ? 7 : v.capacity),
                })
              }
            >
              {i === 0 ? <SymbolIcon name="user" /> : <Icon name="people" />}
              <span>
                {i === 0 ? 'מפגש אישי' : 'מפגש קבוצתי'}
                <small>{i === 0 ? 'מטופל אחד' : 'עד עשרה משתתפים כולל מטפלות'}</small>
              </span>
              {v.mode === mode && <SymbolIcon name="check" />}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="foyer-formline">
        <label>
          שם המפגש <small>(אופציונלי)</small>
          <input
            dir="auto"
            maxLength={100}
            value={v.title}
            onChange={(e) => update({ ...v, title: e.target.value })}
            placeholder="שם כללי, ללא פרטים מזהים"
          />
        </label>
        <label>
          {managed ? "שם מהחשבון" : "כינוי"}
          <input readOnly={managed}
            dir="auto"
            maxLength={32}
            required
            autoComplete="off"
            placeholder="שם להצגה בחדר"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
        </label>
      </div>
      <fieldset>
        <legend>הרכב המטפלות</legend>
        <div className="foyer-pair foyer-hosts">
          {[1, 2].map((n) => (
            <button
              key={n}
              type="button"
              disabled={n === 1 && paired}
              aria-pressed={v.hosts === n}
              onClick={() => update({ ...v, hosts: n, capacity: Math.min(v.capacity, 10 - n) })}
            >
              {n === 1 ? <SymbolIcon name="user" /> : <Icon name="people" />}
              {n === 1 ? 'מטפלת אחת' : 'שתי מטפלות'}
            </button>
          ))}
        </div>
        {paired && <small>שתי המטפלות כבר הצטרפו למפגש.</small>}
      </fieldset>
      <div className="foyer-formline">
        {!personal && (
          <div role="group" aria-label="מספר מטופלים בקבוצה">
            מספר מטופלים בקבוצה
            <span className="foyer-stepper">
              <button
                type="button"
                aria-label="הפחתת מספר המטופלים"
                disabled={v.capacity <= 2}
                onClick={() => update({ ...v, capacity: v.capacity - 1 })}
              >
                <SymbolIcon name="minus" />
              </button>
              <output>{v.capacity}</output>
              <button
                type="button"
                aria-label="הגדלת מספר המטופלים"
                disabled={v.capacity >= max}
                onClick={() => update({ ...v, capacity: v.capacity + 1 })}
              >
                <Icon name="plus" />
              </button>
            </span>
          </div>
        )}
        <DurationField minutes={v.duration} change={duration => update({ ...v, duration })} />
      </div>
      <div className="foyer-schedule">
        {managed ? <small>לתכנון מפגש עתידי יש לפתוח את היומן.</small> : <label>
          <input
            type="checkbox"
            checked={schedule}
            onChange={(e) => {
              setSchedule(e.target.checked);
              if (!e.target.checked) update({ ...v, startsAt: '' });
            }}
          />
          מועד המפגש <small>(אופציונלי)</small>
        </label>}
        {!managed && schedule && (
          <input
            type="datetime-local"
            dir="ltr"
            aria-label="תאריך ושעת המפגש"
            required
            value={v.startsAt}
            onChange={(e) => update({ ...v, startsAt: e.target.value })}
          />
        )}
        <DurationHelp minutes={v.duration} />
      </div>
      <div className="foyer-approval">
        <SymbolIcon name="privacy" />
        כניסת משתתפים מחייבת אישור מטפלת
      </div>
      <div className="foyer-actions">
        <button type="button" className="foyer-quiet" onClick={back}>
          חזרה
        </button>
        <button className="foyer-primary" disabled={!alias.trim()}>
          המשך להרשאות
          <Icon name="left" />
        </button>
      </div>
    </form>
  );
}
function PermissionSetup({
  value: v,
  update,
  save,
  back,
  busy,
  editing,
}: {
  value: Settings;
  update: (v: Settings) => void;
  save: () => void;
  back: () => void;
  busy: boolean;
  editing: boolean;
}) {
  const count = permissionItems.filter(([keys]) => keys.every((k) => v.permissions[k])).length;
  return (
    <section className="foyer-permissions">
      <h2>
        <SymbolIcon name="privacy" />
        הרשאות הילדים
      </h2>
      <div className="foyer-switches">
        {permissionItems.map(([keys, label]) => {
          const checked = keys.every((k) => v.permissions[k]);
          return (
            <label key={keys[0]}>
              <span>
                <SymbolIcon name={permissionSymbols[keys[0]]} />
                {label}
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={checked}
                onChange={(e) => {
                  const permissions = { ...v.permissions };
                  for (const k of keys) permissions[k] = e.target.checked;
                  update({ ...v, permissions });
                }}
              />
            </label>
          );
        })}
      </div>
      <fieldset className="foyer-dialogue">
        <legend>שיחה בקבוצה</legend>
        <label>דיבור בפתיחה
          <select value={v.speech} onChange={e=>update({...v,speech:e.target.value as Settings['speech']})}>
            <option value="free">שיחה חופשית</option>
            <option value="turn">לפי התור והצוות</option>
            <option value="staff">צוות בלבד</option>
            <option value="actors">שחקנים על הבמה והצוות</option>
          </select>
        </label>
        <label><input type="checkbox" checked={v.hideNames}
          onChange={e=>update({...v,hideNames:e.target.checked})}/>כינויים ממוספרים בין הילדים</label>
        <label><input type="checkbox" checked={v.reactions}
          onChange={e=>update({...v,reactions:e.target.checked})}/>תגובות ומחיאות כפיים שקטות</label>
      </fieldset>
      <div className="foyer-permission-count" role="status">
        <SymbolIcon name="check" />
        <strong>
          {count} מתוך {permissionItems.length}
        </strong>{' '}
        פעולות זמינות לילדים. תוכלי לשנות אותן גם בהמשך.
      </div>
      <div className="foyer-actions">
        <button className="foyer-quiet" onClick={back}>
          חזרה
        </button>
        <button className="foyer-primary" disabled={busy} onClick={save}>
          {editing ? 'שמירת השינויים' : 'יצירת מפגש'}
          <Icon name="left" />
        </button>
      </div>
    </section>
  );
}
function Invitations({
  room,
  go,
  cancel,
  session: s,
}: {
  room: Snapshot;
  go: (page: Screen) => void;
  cancel: () => void;
  session: Session;
}) {
  const [co, setCo] = useState(false);
  const secondary = room.people.find((p) => p.isHost && p.id !== room.selfId);
  return (
    <div className="foyer-saved">
      <div className="foyer-check">
        <SymbolIcon name="check" />
      </div>
      <h2>ההזמנה מוכנה</h2>
      <p>
        קישור למשתתפים במפגש <bdi>{meetingName(room)}</bdi>
      </p>
      <InvitationActions room={room} />
      <div className="foyer-pair foyer-edit">
        {room.hostInvite && room.director.hosts === 2 && (
          <button onClick={() => setCo(true)}>
            <Icon name="people" />
            <span>
              הזמנת מטפלת נוספת<small>הזמנה נפרדת למטפלת מורשית</small>
            </span>
          </button>
        )}
        <button onClick={() => go('details')}>
          <Icon name="pencil" />
          <span>
            חזרה לעריכה<small>שינוי פרטי המפגש</small>
          </span>
        </button>
      </div>
      {secondary && (
        <p className="foyer-partner" role="status">
          מטפלת נוספת · <bdi>{secondary.name}</bdi> · {secondary.online ? 'מחוברת' : 'אינה מחוברת כרגע'}
        </p>
      )}
      {co && room.hostInvite && room.director.hosts === 2 && (
        <Popup title="הזמנת מטפלת נוספת" close={() => setCo(false)}>
          <p>הקישור הזה מיועד רק למטפלת נוספת. כדי להצטרף היא תצטרך להתחבר לחשבון משלה.</p>
          <InvitationActions room={room} staff />
        </Popup>
      )}
      <Admission room={room} session={s} />
      <div className="foyer-actions">
        <button className="foyer-quiet" onClick={cancel}>
          ביטול
        </button>
        <button className="foyer-primary" onClick={() => go('equipment')}>
          המשך להכנת המפגש
          <Icon name="left" />
        </button>
      </div>
    </div>
  );
}
export function MeetingSetup(props: Props) {
  const { session: s, page, go, cancel, alias, setAlias } = props,
    room = s.state;
  const [saved] = useState<Settings>(() => defaults(room));
  const [draft, setDraft] = useState(saved);
  const [name, setName] = useState(alias);
  useEffect(() => setName(alias), [alias]);
  const editing = page === 'details' || page === 'permissions';
  const conflict = editing && !!room && JSON.stringify(defaults(room)) !== JSON.stringify(saved);
  const onSave = async () => {
    if (conflict || !name.trim()) return;
    const data = {
      ...draft,
      title: draft.title.trim() || (draft.mode === 'individual' ? 'מפגש אישי' : 'מפגש קבוצתי'),
    };
    const self = room?.people.find((p) => p.id === room.selfId);
    if (
      room &&
      self?.name !== name.trim() &&
      !(await s.command(direct('alias', { value: name.trim() })))
    )
      return;
    if (room) setAlias(name.trim());
    const ok = await s.command(
      room ? direct('settings', data) : { op: 'create', name: name.trim(), seed: false, ...data },
    );
    if (ok) go('invitation');
  };
  if (page === 'dashboard') return <Dashboard {...props} />;
  const step = page === 'details' ? 1 : page === 'permissions' ? 2 : 3;
  const me = room?.people.find((p) => p.id === room.selfId);
  const preparing = page === 'equipment' && room;
  return (
    <div className="foyer-wizard">
      <h1>
        <SymbolIcon name={preparing ? 'camera' : 'calendar'} />
        {preparing ? 'הכנה למפגש' : room && step < 3 ? 'עריכת מפגש' : 'יצירת מפגש חדש'}
      </h1>
      <ol className="foyer-steps" aria-label="שלבי יצירת מפגש">
        {['הגדרת מפגש', 'הגדרת הרשאות', 'הזמנת משתתפים'].map((label, i) => (
          <li
            key={label}
            aria-current={step === i + 1 ? 'step' : undefined}
            data-current={step >= i + 1}
          >
            <b>{step > i + 1 ? <SymbolIcon name="check" /> : i + 1}</b>
            {label}
          </li>
        ))}
      </ol>
      {preparing ? (
        <>
          {s.mediaProfile === 'off' && (
            <p role="status" className="foyer-explainer">
              אין חיבור ל־LiveKit. אפשר לבדוק את הציוד כאן, אבל במפגש לא יועברו קול ותמונה.
            </p>
          )}
          <Preflight
            online={s.online}
            busy={s.busy}
            back={() => go('invitation')}
            start={() => s.command({ op: 'start' })}
            alias={me?.name || alias}
            cloud={s.mediaProfile === 'cloud'}
          />
          <Admission room={room} session={s} />
        </>
      ) : conflict ? (
        <section className="foyer-sheet foyer-conflict" role="alert">
          <h2>הגדרות המפגש השתנו</h2>
          <p>המטפלת השנייה עדכנה את המפגש. כדי להמשיך בעריכה, פתחי שוב את פרטי המפגש המעודכנים.</p>
          <button className="foyer-primary" onClick={() => go('invitation')}>
            חזרה למפגש המעודכן
          </button>
        </section>
      ) : (
        <div className="foyer-sheet">
          {page === 'details' && (
            <Details
              value={draft}
              update={setDraft}
              alias={name}
              setAlias={setName}
              managed={s.managed}
              paired={!!room?.people.some((p) => p.isHost && p.id !== room.selfId)}
              submit={(e) => {
                e.preventDefault();
                go('permissions');
              }}
              back={() => go(room ? 'invitation' : 'dashboard')}
            />
          )}
          {page === 'permissions' && (
            <PermissionSetup
              value={draft}
              update={setDraft}
              save={() => void onSave()}
              back={() => go('details')}
              busy={s.busy || !s.online}
              editing={!!room}
            />
          )}
          {page === 'invitation' && room && (
            <Invitations room={room} go={go} cancel={cancel} session={s} />
          )}
        </div>
      )}
    </div>
  );
}
