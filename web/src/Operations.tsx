import { useEffect, useState, type FormEvent } from 'react';
import { Address, DramaLogo, Popup, SymbolIcon, type Session } from './FoyerParts';
import { send, type Staff } from './room';
import './operations.css';

type Input = Record<string, unknown>;
type User = Staff & {
  full_name: string;
  status: string;
  version: number;
  email: string;
  created_at: string;
  activated_at: string | null;
  expires: string | null;
};
type Plan = {
  id: string;
  title: string;
  starts: string;
  duration: number;
  capacity: number;
  version: number;
  mode: string;
  status: string;
  staff: string[];
  expires: string | null;
  secondary_expires: string | null;
};
type Link = { link: string; expires: string };
type Entry = { occurred: string; actor: string; action: string; target: string };
type TeamMember = { id: string; name: string };
type CalendarData = { meetings: Plan[]; team: TeamMember[] };
type TeamData = { team: User[]; more: boolean };
type Shared = { staff: Staff; s: Session };
const statuses: Record<string, string> = {
  active: 'פעיל',
  invited: 'ממתין להפעלה',
  suspended: 'מושבת',
  opened: 'נפתח',
  planned: 'מתוכנן',
  cancelled: 'בוטל',
  ended: 'הסתיים',
  interrupted: 'הופסק',
};
const actions: Record<string, string> = {
  activate: 'הנפקת קישור הפעלה',
  reset: 'הנפקת קישור איפוס',
  suspend: 'השבתה',
  enable: 'החזרה לפעילות',
  edit: 'עדכון פרטים',
  create: 'יצירת חשבון',
  activated: 'הפעלת חשבון',
  password: 'שינוי סיסמה',
  revoke: 'ביטול קישור',
  plan: 'שיבוץ',
  open: 'פתיחת מפגש',
  guest: 'הנפקת הזמנה',
  revokeGuest: 'ביטול הזמנה',
  profile: 'עדכון פרופיל',
  cohost: 'הזמנה להנחיה',
  revokeCohost: 'ביטול הזמנה להנחיה',
  cancel: 'ביטול מפגש',
};
const local = (date: string) =>
  new Intl.DateTimeFormat('he-IL', {
    timeZone: 'Asia/Jerusalem',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(date));
const wall = (date: string) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem',
    dateStyle: 'short',
    timeStyle: 'short',
  })
    .format(new Date(date))
    .replace(' ', 'T');
const active = (date: string | null) => date && +new Date(date) > Date.now();
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
}
async function api<T>(action: string, values: Input = {}) {
  const result = await send({ ...values, op: 'ops', action });
  if (!result.ok) throw Error(result.error || 'הפעולה לא הושלמה');
  return result.data as T;
}
function useData<T>(action: string, params: Input = {}) {
  const [data, set] = useState<T>(),
    [error, warn] = useState(''),
    [tick, refresh] = useState(0),
    [busy, wait] = useState(false);
  const query = JSON.stringify(params);
  useEffect(() => {
    let current = true;
    wait(true);
    warn('');
    api<T>(action, JSON.parse(query))
      .then((v) => {
        if (current) set(v);
      })
      .catch((e) => {
        if (current) {
          set(undefined);
          warn(e.message);
        }
      })
      .finally(() => {
        if (current) wait(false);
      });
    return () => {
      current = false;
    };
  }, [action, query, tick]);
  return { data, error, busy, reload: () => refresh((t) => t + 1) };
}
function useAction() {
  const [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [link, show] = useState<Link>();
  async function run(action: string, values: Input, done: () => void) {
    if (busy) return;
    warn('');
    wait(true);
    try {
      const result = await api<Partial<Link>>(action, values);
      if (result.link && result.expires) show({ link: result.link, expires: result.expires });
      done();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return {
    error,
    busy,
    run,
    clear: () => warn(''),
    popup: link && <Issued value={link} close={() => show(undefined)} />,
  };
}
function Issued({ value, close }: { value: Link; close: () => void }) {
  const url = location.origin + location.pathname + '#' + value.link;
  const [note, set] = useState('הקישור הונפק. הוא יוצג כאן פעם אחת בלבד.');
  return (
    <Popup
      title={
        value.link.startsWith('join=')
          ? 'קישור למשתתפים'
          : value.link.startsWith('joinHost=')
            ? 'קישור להנחיה נוספת'
            : 'קישור אישי לצוות'
      }
      close={close}
    >
      <p>בתוקף עד {local(value.expires)} לפי שעון ישראל. יש להעביר בערוץ מאושר בלבד.</p>
      <input aria-label="קישור חדש" readOnly dir="ltr" value={url} onFocus={(e) => e.target.select()} />
      <p role="status">{note}</p>
      <button
        className="foyer-primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set('הקישור הועתק');
          } catch {
            set('יש לסמן את הקישור ולהעתיק אותו ידנית');
          }
        }}
      >
        העתקת הקישור
      </button>
    </Popup>
  );
}
function NewPassword() {
  const [shown, set] = useState(false);
  return (
    <>
      <label>
        סיסמה חדשה
        <input
          autoComplete="new-password"
          name="password"
          type={shown ? 'text' : 'password'}
          minLength={12}
          maxLength={128}
          required
        />
      </label>
      <small>בין 12 ל־128 תווים</small>
      <label>
        אימות הסיסמה
        <input
          name="verify"
          autoComplete="new-password"
          type={shown ? 'text' : 'password'}
          minLength={12}
          maxLength={128}
          required
        />
      </label>
      <button type="button" className="foyer-quiet" aria-pressed={shown} onClick={() => set(!shown)}>
        {shown ? 'הסתרת סיסמאות' : 'הצגת סיסמאות'}
      </button>
    </>
  );
}
export function PasswordChange() {
  const [note, warn] = useState('');
  const a = useAction();
  return (
    <form
      className="ops-form"
      onSubmit={(e) => {
        const v = form(e);
        if (v.verify !== v.password) return warn('הסיסמאות אינן תואמות');
        warn('');
        void a.run('password', { oldPassword: v.oldPassword, password: v.password }, () =>
          warn('הסיסמה שונתה. יש להתחבר מחדש.'),
        );
      }}
    >
      <label>
        סיסמה נוכחית
        <input type="password" autoComplete="current-password" name="oldPassword" required />
      </label>
      <NewPassword />
      <p>לאחר העדכון יהיה צורך להתחבר מחדש בכל המכשירים.</p>
      {(note || a.error) && <p role="alert">{note || a.error}</p>}
      <button className="foyer-primary" disabled={a.busy}>
        שינוי סיסמה
      </button>
    </form>
  );
}
export function AccountLink({
  s,
  link,
  done,
}: {
  s: Session;
  link: { purpose: string; token: string };
  done: () => void;
}) {
  const activate = link.purpose === 'activate';
  const [details, set] = useState<Partial<User>>(),
    [error, warn] = useState(''),
    [busy, wait] = useState(false),
    [success, ok] = useState(false);
  useEffect(() => {
    if (!s.online) return;
    let current = true;
    void send({ op: 'inspectLink', ...link }).then((r) => {
      if (!current) return;
      if (r.ok) set(r.data as Partial<User>);
      else warn(r.error || 'הקישור אינו תקף');
    });
    return () => {
      current = false;
    };
  }, [s.online, link]);
  return (
    <main className="foyer-start foyer-portal">
      <section className="foyer-sheet ops-account">
        <h1>{activate ? 'הגדרת החשבון שלך' : 'הגדרת סיסמה חדשה'}</h1>
        {error && <p role="alert">{error}</p>}
        {success ? (
          <p role="status">
            {activate ? 'החשבון הופעל' : 'הסיסמה עודכנה'}. אפשר להיכנס עם הסיסמה החדשה.
          </p>
        ) : details ? (
          <form
            className="ops-form"
            onSubmit={async (e) => {
              const v = form(e);
              if (v.verify !== v.password) return warn('הסיסמאות אינן תואמות');
              wait(true);
              warn('');
              const result = await send({
                op: 'consumeLink',
                ...link,
                password: v.password,
                name: v.name,
                address: v.address,
              });
              wait(false);
              if (result.ok) ok(true);
              else warn(result.error || 'לא ניתן לעדכן את החשבון');
            }}
          >
            {activate && (
              <>
                <label>
                  דוא״ל
                  <input readOnly value={details.email} dir="ltr" autoComplete="username" />
                </label>
                <label>
                  שם תצוגה
                  <input name="name" maxLength={32} defaultValue={details.name} required />
                </label>
                <Address value={details.address} />
              </>
            )}
            <NewPassword />
            <button className="foyer-primary" disabled={busy || !s.online}>
              {activate ? 'הפעלת החשבון' : 'עדכון סיסמה'}
            </button>
          </form>
        ) : (
          !error && <p role="status">בדיקת הקישור…</p>
        )}
        <button className="foyer-quiet" onClick={done}>
          חזרה לכניסת צוות
        </button>
      </section>
    </main>
  );
}
function Accounts({ initial }: { initial: string }) {
  const [status, filter] = useState(initial),
    [role, byRole] = useState(''),
    [query, search] = useState(''),
    [page, go] = useState(0);
  const [editing, edit] = useState<Partial<User>>(),
    [email, setEmail] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query), 220);
    return () => window.clearTimeout(timer);
  }, [query]);
  const list = useData<TeamData>('team', { status, role, query: term, page }),
    a = useAction();
  const open = (item: Partial<User>) => {
    a.clear();
    setEmail(item.email || '');
    edit(item);
  };
  const update = (u: User, action: string) =>
    void a.run(action, { id: u.id, version: u.version, verified: action === 'reset' }, list.reload);
  return (
    <div className="ops-panel">
      <div className="ops-row">
        <input
          type="search"
          aria-label="חיפוש בצוות"
          placeholder="שם או כתובת דוא״ל"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            go(0);
          }}
        />
        <select
          aria-label="סינון תפקיד"
          value={role}
          onChange={(e) => {
            byRole(e.target.value);
            go(0);
          }}
        >
          <option value="">כל התפקידים</option>
          <option value="admin">ניהול</option>
          <option value="therapist">טיפול</option>
        </select>
        <select
          aria-label="סינון סטטוס"
          value={status}
          onChange={(e) => {
            filter(e.target.value);
            go(0);
          }}
        >
          <option value="">כל החשבונות</option>
          <option value="active">פעילים</option>
          <option value="invited">ממתינים להפעלה</option>
          <option value="suspended">מושבתים</option>
        </select>
        <button className="foyer-primary" onClick={() => open({})}>
          חשבון חדש
        </button>
      </div>
      {(list.error || (!editing && a.error)) && <p role="alert">{list.error || a.error}</p>}
      {list.busy && <p role="status">טוענים את הצוות…</p>}
      {list.data?.team.length === 0 && <p>אין חשבונות להצגה.</p>}
      {list.data?.team.map((u) => (
        <article key={u.id} className="ops-card">
          <div>
            <h3>
              <bdi>{u.full_name}</bdi> · {u.role === 'admin' ? 'ניהול' : 'טיפול'}
            </h3>
            <p>
              <bdi>{u.email}</bdi>
            </p>
            <small>
              שם תצוגה {u.name} · נוצר {local(u.created_at)}{' '}
              {u.activated_at && '· הופעל ' + local(u.activated_at)}
            </small>
          </div>
          <div>
            <strong>{statuses[u.status]}</strong>
            {u.expires && (
              <p>
                {active(u.expires) ? 'קישור עד ' : 'הקישור פג '}
                {local(u.expires)}
              </p>
            )}
          </div>
          {u.role === 'therapist' && (
            <fieldset className="ops-row" disabled={a.busy || list.busy}>
              <button onClick={() => open(u)}>עריכה</button>
              {u.status === 'invited' && <button onClick={() => update(u, 'renew')}>הנפקה מחדש</button>}
              {u.status === 'active' && (
                <button
                  onClick={() => {
                    if (confirm('האם זהות בעל החשבון אומתה לפי הנוהל? קישור חדש יבטל את הקודם.'))
                      update(u, 'reset');
                  }}
                >
                  איפוס סיסמה
                </button>
              )}
              {active(u.expires) && <button onClick={() => update(u, 'revoke')}>ביטול קישור</button>}
              {u.status === 'active' && (
                <button
                  className="ops-danger"
                  onClick={() => {
                    if (confirm('להשבית את החשבון ולנתק אותו מכל המפגשים?')) update(u, 'suspend');
                  }}
                >
                  השבתה
                </button>
              )}
              {u.status === 'suspended' && (
                <button onClick={() => update(u, 'enable')}>החזרה לפעילות</button>
              )}
            </fieldset>
          )}
        </article>
      ))}
      <div className="ops-row">
        <button onClick={list.reload}>רענון</button>
        {page > 0 && <button onClick={() => go(page - 1)}>הקודם</button>}
        {list.data?.more && <button onClick={() => go(page + 1)}>הבא</button>}
      </div>
      {editing && (
        <Popup title={editing.id ? 'עריכת חשבון' : 'חשבון צוות חדש'} close={() => edit(undefined)}>
          <form
            className="ops-form"
            onSubmit={(e) =>
              void a.run(
                editing.id ? 'edit' : 'create',
                { ...form(e), id: editing.id, version: editing.version },
                () => {
                  edit(undefined);
                  list.reload();
                },
              )
            }
          >
            <p>תפקיד טיפולי. יצירת מנהל נוסף אינה זמינה כאן.</p>
            <label>
              שם מלא
              <input name="full_name" maxLength={80} defaultValue={editing.full_name} required />
            </label>
            <label>
              שם תצוגה
              <input name="name" maxLength={32} defaultValue={editing.name} required />
            </label>
            <label>
              דוא״ל
              <input
                name="email"
                dir="ltr"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <Address value={editing.address} />
            {editing.id && email !== editing.email && (
              <>
                <p>שינוי כתובת ינתק את החשבון ויבטל קישורים קודמים.</p>
                <label>
                  סיסמת הניהול שלך
                  <input name="oldPassword" type="password" autoComplete="current-password" required />
                </label>
              </>
            )}
            {a.error && <p role="alert">{a.error}</p>}
            <button className="foyer-primary" disabled={a.busy}>
              {editing.id ? 'שמירת פרטים' : 'יצירת חשבון והפקת קישור'}
            </button>
          </form>
        </Popup>
      )}
      {a.popup}
    </div>
  );
}

function Planner({
  staff,
  team,
  plan,
  save,
  error,
  busy,
  close,
}: {
  staff: Staff;
  team: TeamMember[];
  plan: Partial<Plan>;
  save: (data: Input) => void;
  error: string;
  busy: boolean;
  close: () => void;
}) {
  const [mode, setMode] = useState(plan.mode || 'group'),
    [second, pair] = useState(plan.staff?.[1] || '');
  const [primary, assign] = useState(plan.staff?.[0] || (staff.role === 'therapist' ? staff.id : ''));
  return (
    <Popup title={plan.id ? 'עריכת השיבוץ' : 'תכנון מפגש'} close={close}>
      <form
        className="ops-form"
        onSubmit={(e) => {
          const data = form(e);
          save({
            ...data,
            staff: [primary, second].filter(Boolean),
            id: plan.id,
            version: plan.version,
            capacity: mode === 'individual' ? 1 : data.capacity,
          });
        }}
      >
        <label>
          שם כללי ללא פרטים מזהים
          <input
            name="title"
            required
            maxLength={100}
            defaultValue={plan.title}
            placeholder="מפגש קבוצתי"
          />
        </label>
        <label>
          סוג המפגש
          <select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="group">קבוצתי</option>
            <option value="individual">אישי</option>
          </select>
        </label>
        <div className="ops-row">
          <label>
            תאריך ושעה בישראל
            <input
              type="datetime-local"
              dir="ltr"
              name="starts"
              required
              defaultValue={plan.starts && wall(plan.starts)}
            />
          </label>
          <label>
            משך בדקות
            <input
              type="number"
              name="duration"
              min={1}
              max={1440}
              defaultValue={plan.duration || 45}
              required
            />
          </label>
          {mode === 'group' && (
            <label>
              מספר משתתפים
              <input
                type="number"
                min={2}
                max={second ? 8 : 9}
                name="capacity"
                defaultValue={plan.capacity === 1 ? 7 : plan.capacity || 7}
                required
              />
            </label>
          )}
        </div>
        <label>
          הנחיה ראשית
          <select
            required
            value={primary}
            disabled={staff.role !== 'admin'}
            onChange={(e) => {
              assign(e.target.value);
              if (e.target.value === second) pair('');
            }}
          >
            <option value="">בחירת איש צוות</option>
            {team.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          הנחיה נוספת
          <select value={second} onChange={(e) => pair(e.target.value)}>
            <option value="">ללא</option>
            {team
              .filter((t) => t.id !== primary)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </label>
        {plan.id && <p>עדכון השיבוץ מבטל את הקישור הקודם. יש להנפיק הזמנה חדשה.</p>}
        {error && <p role="alert">{error}</p>}
        <button className="foyer-primary" disabled={busy}>
          שמירת השיבוץ
        </button>
      </form>
    </Popup>
  );
}
function inRange(date: string, range: string, anchor: string) {
  if (range === 'all' || !anchor) return true;
  if (range === 'day') return date === anchor;
  if (range === 'month') return date.startsWith(anchor.slice(0, 7));
  const start = Date.parse(anchor) - new Date(anchor).getUTCDay() * 86400000;
  return Date.parse(date) >= start && Date.parse(date) < start + 7 * 86400000;
}
export function Calendar({
  staff,
  s,
  past = false,
  opened,
  invitations = false,
  pending = false,
}: Shared & {
  past?: boolean;
  opened?: () => void;
  invitations?: boolean;
  pending?: boolean;
}) {
  const list = useData<CalendarData>('calendar', { past }),
    a = useAction();
  const [editing, edit] = useState<Partial<Plan>>(),
    [query, search] = useState(''),
    [role, filter] = useState(''),
    [mode, setMode] = useState('');
  const [range, change] = useState('all'),
    [day, select] = useState(wall(new Date().toISOString()).slice(0, 10)),
    [status, setStatus] = useState(pending ? 'pending' : '');
  const admin = staff.role === 'admin';
  const data = list.data;
  const plans = data?.meetings.filter(
    (p) =>
      (!query || p.title.includes(query)) &&
      (!mode || p.mode === mode) &&
      (!role || p.staff.includes(role)) &&
      (status === 'pending'
        ? p.status === 'planned' && !active(p.expires)
        : !status || status === p.status) &&
      inRange(wall(p.starts).slice(0, 10), range, day),
  );
  const start = (plan: Partial<Plan>) => {
    a.clear();
    edit(plan);
  };
  return (
    <div className="ops-panel">
      <div className="ops-row">
        <h3>{past ? 'מפגשים קודמים' : invitations ? 'הזמנות למשתתפים' : 'יומן מפגשים'}</h3>
        {!past && !invitations && (
          <button className="foyer-primary" onClick={() => start({})}>
            תכנון מפגש
          </button>
        )}
        <button onClick={list.reload}>רענון</button>
      </div>
      <div className="ops-row">
        <input
          aria-label="חיפוש ביומן"
          type="search"
          placeholder="שם המפגש"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="תצוגה" value={range} onChange={(e) => change(e.target.value)}>
          <option value="all">רשימה</option>
          <option value="day">יום</option>
          <option value="week">שבוע</option>
          <option value="month">חודש</option>
        </select>
        {range !== 'all' && (
          <input
            type="date"
            value={day}
            aria-label="תאריך ביומן"
            onChange={(e) => select(e.target.value)}
          />
        )}
        {admin && (
          <select aria-label="סינון צוות" value={role} onChange={(e) => filter(e.target.value)}>
            <option value="">כל הצוות</option>
            {data?.team.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        <select value={mode} aria-label="סוג המפגש" onChange={(e) => setMode(e.target.value)}>
          <option value="">כל הסוגים</option>
          <option value="group">קבוצתי</option>
          <option value="individual">אישי</option>
        </select>
        <select value={status} aria-label="מצב מפגש" onChange={(e) => setStatus(e.target.value)}>
          <option value="">כל המצבים</option>
          {(past ? ['ended', 'cancelled', 'interrupted'] : ['planned', 'opened']).map((k) => (
            <option key={k} value={k}>
              {statuses[k]}
            </option>
          ))}
          {!past && <option value="pending">ללא קישור תקף</option>}
        </select>
      </div>
      <small>כל המועדים לפי שעון ישראל. פרטים תפעוליים בלבד.</small>
      {list.busy && <p role="status">טוענים את היומן…</p>}
      {(list.error || (!editing && a.error)) && <p role="alert">{list.error || a.error}</p>}
      {!list.busy && plans?.length === 0 && <p>אין מפגשים להצגה.</p>}
      {plans?.map((p) => {
        const args = { id: p.id, version: p.version };
        const canEdit = admin || p.staff[0] === staff.id;
        const action = (op: string) => void a.run(op, args, list.reload);
        return (
          <article className="ops-card" key={p.id}>
            <div>
              <h3>{p.title}</h3>
              <p>
                {local(p.starts)} · {p.duration} דקות · {statuses[p.status]}
              </p>
              <small>
                {p.mode === 'group' ? 'קבוצה עד ' + p.capacity : 'מפגש אישי'} ·{' '}
                {p.staff
                  .map((id) => data?.team.find((t) => t.id === id)?.name || 'חשבון מושבת')
                  .join(', ')}
              </small>
              {p.expires && !past && (
                <p>
                  {active(p.expires) ? 'קישור בתוקף עד ' : 'הקישור פג '}
                  {local(p.expires)}
                </p>
              )}
            </div>
            {past && canEdit && (
              <button
                className="foyer-quiet"
                onClick={() =>
                  start({
                    title: p.title,
                    mode: p.mode,
                    duration: p.duration,
                    capacity: p.capacity,
                    staff: p.staff,
                  })
                }
              >
                שכפול למפגש חדש
              </button>
            )}
            {!past && p.status === 'planned' && (
              <fieldset className="ops-row" disabled={a.busy || list.busy || s.busy}>
                {!admin && canEdit && (
                  <button
                    className="foyer-primary"
                    onClick={async () => {
                      if (await s.command({ op: 'create', plan: p.id, version: p.version })) opened?.();
                    }}
                  >
                    הכנה למפגש
                  </button>
                )}
                <button
                  onClick={() => {
                    if (!active(p.expires) || confirm('לבטל את הקישור הקודם ולהנפיק קישור חדש?'))
                      action('guest');
                  }}
                >
                  {active(p.expires) ? 'החלפת קישור' : 'הנפקת קישור'}
                </button>
                {active(p.expires) && <button onClick={() => action('revokeGuest')}>ביטול קישור</button>}
                {p.staff.length === 2 && canEdit && (
                  <>
                    <button
                      onClick={() => {
                        if (!active(p.secondary_expires) || confirm('להחליף את ההזמנה להנחיה?'))
                          action('cohost');
                      }}
                    >
                      {active(p.secondary_expires) ? 'החלפת הזמנה להנחיה' : 'הזמנה להנחיה נוספת'}
                    </button>
                    {active(p.secondary_expires) && (
                      <button onClick={() => action('revokeCohost')}>ביטול הזמנה להנחיה</button>
                    )}
                  </>
                )}
                {!invitations && canEdit && (
                  <>
                    <button onClick={() => start(p)}>עריכה</button>
                    <button
                      className="ops-danger"
                      onClick={() => {
                        if (confirm('לבטל את המפגש ואת כל ההזמנות שלו?')) action('cancel');
                      }}
                    >
                      ביטול מפגש
                    </button>
                  </>
                )}
              </fieldset>
            )}
          </article>
        );
      })}
      {data && editing && (
        <Planner
          staff={staff}
          team={data.team}
          plan={editing}
          save={(v) =>
            void a.run('plan', v, () => {
              edit(undefined);
              list.reload();
            })
          }
          error={a.error}
          busy={a.busy}
          close={() => edit(undefined)}
        />
      )}
      {a.popup}
    </div>
  );
}
function Audit() {
  const [filter, set] = useState(''),
    [date, select] = useState('');
  const { data, error, reload } = useData<{ audit: Entry[] }>('audit', { filter, date });
  return (
    <div className="ops-panel">
      <div className="ops-row">
        <select aria-label="סוג פעולה" value={filter} onChange={(e) => set(e.target.value)}>
          <option value="">כל הפעולות</option>
          {Object.entries(actions).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input type="date" aria-label="תאריך" value={date} onChange={(e) => select(e.target.value)} />
        <button onClick={reload}>רענון</button>
      </div>
      <small>100 הפעולות האחרונות שהושלמו, לפי שעון ישראל</small>
      {error && <p role="alert">{error}</p>}
      {!data?.audit.length && <p>אין פעולות להצגה.</p>}
      {data?.audit.map((a, i) => (
        <article className="ops-card" key={i}>
          <strong>
            {actions[a.action]} · {local(a.occurred)}
          </strong>
          <details>
            <summary>מזהי הפעולה</summary>
            <small>מבצע הפעולה <bdi>{a.actor || 'הקמה'}</bdi></small>
            <br />
            <small>יעד <bdi>{a.target}</bdi></small>
          </details>
        </article>
      ))}
    </div>
  );
}
const labels = {
  home: 'ניהול המערכת',
  team: 'צוות',
  calendar: 'יומן',
  invites: 'הזמנות',
  audit: 'ביקורת',
  settings: 'הגדרות',
};
type Page = keyof typeof labels;
function Overview({ go }: { go: (page: Page, status?: string) => void }) {
  const { data, error, busy, reload } = useData<Record<string, number>>('home');
  return (
    <div className="ops-panel">
      <p>ניהול חשבונות ושיבוץ הצוות. אין כאן גישה לחדרי טיפול או למשתתפים.</p>
      <div className="ops-tiles">
        {Object.entries({
          active: 'חשבונות פעילים',
          invited: 'ממתינים להפעלה',
          planned: 'מפגשים מתוכננים',
          pending: 'מפגשים ללא קישור תקף',
        }).map(
          ([k, title]) =>
            data?.[k] !== undefined && (
              <button
                key={k}
                onClick={() =>
                  go(k === 'pending' ? 'invites' : k === 'planned' ? 'calendar' : 'team', k)
                }
              >
                <strong>{data[k]}</strong>
                {title}
              </button>
            ),
        )}
      </div>
      {busy && <p role="status">טוענים נתונים…</p>}
      {error && <p role="alert">{error}</p>}
      <div className="ops-row">
        <button onClick={() => go('team')}>ניהול הצוות</button>
        <button onClick={reload}>רענון</button>
      </div>
    </div>
  );
}
export function AdminWorkspace({ staff, s }: Shared) {
  const [page, set] = useState<Page>('home'),
    [filter, init] = useState('');
  const go = (p: Page, status = '') => {
    set(p);
    init(status);
  };
  const icons = {
    home: 'home',
    team: 'people',
    calendar: 'calendar',
    invites: 'mail',
    audit: 'privacy',
    settings: 'gear',
  } as const;
  return (
    <main className="foyer-start foyer-admin foyer-overview ops-main">
      <aside className="foyer-sidebar">
        <DramaLogo />
        <nav aria-label="תפריט ניהול">
          {(Object.keys(labels) as Page[]).map(
            (k) =>
              (staff.scheduling || !['calendar', 'invites'].includes(k)) && (
                <button key={k} aria-current={page === k ? 'page' : undefined} onClick={() => go(k)}>
                  <SymbolIcon name={icons[k]} />
                  {labels[k]}
                </button>
              ),
          )}
          <button onClick={() => void s.command({ op: 'signOut' })}>
            <SymbolIcon name="login" />
            התנתקות
          </button>
        </nav>
      </aside>
      <section className="foyer-admin-work">
        <div className="foyer-sheet ops-sheet">
          <header>
            <h1>{labels[page]}</h1>
            <span>{staff.name} · ניהול</span>
          </header>
          {page === 'home' ? (
            <Overview go={go} />
          ) : page === 'team' ? (
            <Accounts key={filter} initial={filter} />
          ) : page === 'audit' ? (
            <Audit />
          ) : page === 'settings' ? (
            <>
              <p>שעון ישראל · הפעלת חשבון למשך 72 שעות · איפוס למשך 20 דקות · כניסת צוות עד 8 שעות</p>
              <h2>שינוי סיסמה</h2>
              <PasswordChange />
            </>
          ) : (
            <Calendar
              key={page + filter}
              staff={staff}
              s={s}
              invitations={page === 'invites'}
              pending={filter === 'pending'}
            />
          )}
        </div>
      </section>
    </main>
  );
}
