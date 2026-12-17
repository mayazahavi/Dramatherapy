import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Art';
import { PersonalInvites } from './PersonalInvites';
import { inviteUrl, cohostUrl, type Snapshot, type useRoom } from './room';
import { direct, type Permission, type Permissions } from './director';
export type Session = ReturnType<typeof useRoom>;

const icons = {
  camera: 'M3 6h12v12H3ZM15 10l6-4v12l-6-4',
  sound: 'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14',
  movement: 'M3 12h18M12 3v18M6 9l-3 3 3 3m12-6 3 3-3 3M9 6l3-3 3 3M9 18l3 3 3-3',
  acting: 'M4 5q6 2 12 0v5q0 7-6 10-6-3-6-10ZM7 10h1m4 0h1m-5 4q2 2 4 0M16 3l5 1v5q0 6-5 8',
  swap: 'M3 8h17l-4-4m4 4-4 4M21 16H4l4 4m-4-4 4-4',
  people: 'M12 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6m1 3q4 1 4 6',
  size: 'M14 4h6v6M20 4 4 20m0-6v6h6',
  props: 'M5 15 6 6q0-2 2-2 4 2 8 0 2 0 2 2l1 9M6 12h12M2 15q10 5 20 0v3q-10 5-20 0Z',
  draw: 'M4 19q1-7 4-4t-4 4ZM9 14l9-11 3 3L11 16M14 19h6',
  warmup:
    'M17 11q0 2-3 5h-4q-3-3-3-5a5 5 0 0 1 10 0ZM10 19h4m-3 3h2M12 2v1M4 5l1 1m14 0 1-1M2 11h2m16 0h2',
  login: 'M15 12H3m5-5-5 5 5 5M12 4h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7',
  mail: 'M3 5h18v14H3ZM3 6l9 7 9-7',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3v.1',
  privacy: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8 12l3 3 5-6',
  eye: 'M2 12q10-15 20 0-10 15-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hidden: 'M2 2l20 20M4 9l-2 3q6 9 14 6m4-3 2-3Q16 3 9 6',
  home: 'M3 11l9-8 9 8v9H15v-7H9v7H3Z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0Z',
  gear: 'M10 3h4l1 2 2 1 2-1 2 3-1 2v3l1 2-2 4-2-1-2 1-1 2h-4l-1-2-2-1-2 1-2-4 1-2v-3L3 8l2-3 2 1 2-1ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  calendar: 'M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16M9 15h6m-3-3v6',
  check: 'M4 12l5 5L20 6',
  copy: 'M7 7h13v14H7ZM4 16H3V3h12v1',
  share:
    'M6 12l10-6M6 13l10 5M7 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  chevron: 'M7 10l5 5 5-5',
  minus: 'M5 12h14',
};
export const permissionSymbols: Record<Permission, keyof typeof icons> = {
  role: 'acting',
  move: 'movement',
  swap: 'swap',
  double: 'people',
  size: 'size',
  props: 'props',
  draw: 'draw',
  background: 'draw',
  warmup: 'warmup',
};
export function SymbolIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      className="foyer-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function DramaLogo() {
  return (
    <div className="foyer-logo" dir="ltr">
      <svg
        viewBox="0 0 144 92"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <g transform="rotate(18 99 44)" stroke="#efb5fa" strokeWidth="5">
          <path d="M70 16Q96 23 127 15 134 64 101 78 85 77 72 56" />
          <path d="M85 39q6-6 12-1m10 1q6-6 11-2m-28 19q11 8 22 0" />
        </g>
        <g transform="rotate(-20 47 42)" stroke="#ffcf9f" strokeWidth="5">
          <path d="M14 16Q44 23 79 16Q82 67 48 80 15 67 14 16Z" fill="#402c57" fillOpacity=".42" />
          <path d="M26 39q6 5 13-1m14 1q6 5 13-1M36 62q11-12 23-1" />
        </g>
      </svg>
      <span>
        <strong>Drama</strong>therapy
      </span>
      <svg className="foyer-flourish" viewBox="0 0 170 16" aria-hidden="true">
        <path d="M1 11Q43-4 87 7T169 4Q137 19 87 11T1 11" fill="#ffcaac" />
      </svg>
    </div>
  );
}
export function Popup({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby={id} className="foyer-popup" onCancel={close}>
      <div className="foyer-row">
        <h2 id={id}>{title}</h2>
        <button type="button" className="foyer-quiet" aria-label="סגירה" onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function InvitationActions({
  room,
  staff = false,
  small = false,
}: {
  room: Snapshot;
  staff?: boolean;
  small?: boolean;
}) {
  const [copied, setCopied] = useState(false),
    [fallback, setFallback] = useState(false),
    [share, setShare] = useState(false);
  const timeout = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(timeout.current), []);
  const url = staff
    ? room.hostInvite
      ? cohostUrl(room.roomId, room.hostInvite)
      : ''
    : inviteUrl(room.guestInvite ?? room.roomId);
  if (!staff && room.personalInvites) return <PersonalInvites room={room} />;
  if (!url) return <p>מטפלת נוספת כבר הצטרפה למפגש.</p>;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFallback(false);
      setCopied(true);
      window.clearTimeout(timeout.current);
      timeout.current = window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setFallback(true);
    }
  }
  return (
    <div className={'foyer-invite' + (small ? ' foyer-invite-small' : '')}>
      {!small && (
        <div className="foyer-masked-link">
          <Icon name="link" />
          <bdi dir="ltr">{location.host}/…/••••••</bdi>
        </div>
      )}
      <div className="foyer-buttons">
        <button
          type="button"
          className={small ? 'foyer-small' : 'foyer-primary'}
          onClick={() => void copy()}
        >
          <SymbolIcon name="copy" />
          {copied ? 'הקישור הועתק' : staff ? 'העתקת קישור למטפלת נוספת' : 'העתקת קישור'}
        </button>
        {!small && (
          <button type="button" className="foyer-secondary" onClick={() => setShare(true)}>
            <SymbolIcon name="share" />
            {staff ? 'שיתוף קישור למטפלת' : 'שיתוף קישור'}
          </button>
        )}
      </div>
      {fallback && (
        <label className="foyer-fallback">
          יש לסמן ולהעתיק את הקישור
          <input
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => setFallback(false)}
          />
        </label>
      )}
      {share && (
        <Popup title={staff ? 'הזמנת מטפלת נוספת' : 'שיתוף קישור'} close={() => setShare(false)}>
          <p>
            {staff
              ? 'הקישור מיועד למטפלת מורשית עם חשבון נפרד.'
              : 'יש להעביר את הקישור רק למשתתפים שהוזמנו ובערוץ שאושר לכך.'}
          </p>
          <p>הקישור נשאר פרטי. המערכת אינה שולחת אותו בעצמה.</p>
          <div className="foyer-buttons">
            <button
              className="foyer-primary"
              onClick={async () => {
                await copy();
                setShare(false);
              }}
            >
              העתקה לשיתוף
            </button>
            <a className="foyer-secondary" target="_blank" rel="noopener noreferrer" href={url}>
              {staff ? 'פתיחת חלון למטפלת נוספת' : 'פתיחת חלון משתתף'} <Icon name="expand" />
            </a>
          </div>
        </Popup>
      )}
    </div>
  );
}
export function Admission({ room: r, session: s }: { room: Snapshot; session: Session }) {
  const admitted = r.people.filter((p) => !p.isHost && p.online);
  if (!r.waiting.length && !admitted.length) return null;
  return (
    <section className="foyer-wait" aria-live="polite">
      {!!admitted.length && (
        <div className="foyer-admitted">
          <h3>בכניסה למפגש ({admitted.length})</h3>
          {admitted.map((p) => (
            <bdi key={p.id}>{p.name}</bdi>
          ))}
        </div>
      )}
      {!!r.waiting.length && <h3>ממתינים לאישור ({r.waiting.length})</h3>}
      {r.waiting.map((p) => (
        <div key={p.id} className="foyer-row">
          <bdi>{p.name}</bdi>
          <div className="foyer-buttons">
            <button
              className="foyer-small"
              onClick={() => void s.command({ op: 'approve', id: p.id })}
              disabled={s.busy}
            >
              אישור כניסה
            </button>
            <button
              onClick={() => void s.command({ op: 'reject', id: p.id })}
              disabled={s.busy}
              className="foyer-quiet"
            >
              דחייה
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
export function Address({value='neutral'}:{value?:string}){
  return <label>לשון פנייה<select name="address" defaultValue={value}>
    <option value="neutral">ניטרלית</option><option value="feminine">נקבה</option><option value="masculine">זכר</option>
  </select></label>
}
export function Profile({
  initial,
  set,
  close,
  session: s,
}: {
  initial: string;
  set: (name: string) => void;
  close: () => void;
  session: Session;
}) {
  const [draft, update] = useState(initial),
    [error, problem] = useState('');
  return (
    <Popup title="הגדרות אישיות" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          if (s.staff && !s.state) {
            const address = new FormData(e.currentTarget).get('address');
            if (!(await s.command({ op: 'ops', action: 'profile', name: draft.trim(), address }))) {
              problem('לא הצלחנו לעדכן את החשבון.');
              return;
            }
          }
          if (s.state?.isHost && !(await s.command(direct('alias', { value: draft.trim() })))) {
            problem('לא הצלחנו לעדכן את הכינוי בחדר.');
            return;
          }
          set(draft.trim());
          close();
        }}
      >
        <p>כאן אפשר לבחור איזה שם יופיע במפגש. השם שונה מפרטי ההתחברות שלך.</p>
        {s.email && (
          <div className="foyer-row">
            חשבון מחובר <bdi>{s.email}</bdi>
          </div>
        )}
        <label>
          כינוי
          <input
            required
            maxLength={32}
            dir="auto"
            autoComplete="off"
            value={draft}
            onChange={(e) => update(e.target.value)}
          />
        </label>
        {s.staff && !s.state && <Address value={s.staff.address} />}
        <p>בחירת מצלמה ומיקרופון זמינה בשלב ההכנה למפגש, לפני הפעלת השיחה.</p>
        {error && <p role="alert">{error}</p>}
        <button className="foyer-primary" disabled={!draft.trim() || s.busy}>
          שמירת ההגדרות
        </button>
      </form>
    </Popup>
  );
}
export const permissionItems: [Permission[], string][] = [
  [['role'], 'משחקי תפקידים'],
  [['move'], 'תנועה במרחב'],
  [['double'], 'בקשות להצטרפות ככפיל'],
  [['swap'], 'בקשות להחלפת תפקידים'],
  [['props'], 'שימוש באביזרים'],
  [['size'], 'שינוי גודל גוף'],
  [['warmup'], 'פעילויות חימום'],
  [['draw', 'background'], 'יצירת רקעים וציור'],
];
export type Settings = {
  mode: 'individual' | 'group';
  title: string;
  capacity: number;
  hosts: number;
  startsAt: string;
  duration: number;
  speech: 'free' | 'turn' | 'actors' | 'staff';
  hideNames: boolean;
  reactions: boolean;
  permissions: Permissions;
};
export function defaults(room?: Snapshot | null): Settings {
  const d = room?.director;
  return {
    mode: room?.mode ?? 'group',
    title: d?.title ?? '',
    capacity: d?.capacity ?? 7,
    hosts: d?.hosts ?? 2,
    startsAt: d?.startsAt?.slice(0, 16) ?? '',
    duration: d?.duration ?? 0,
    speech: room?.tools?.speech === 'selected' ? 'free' : room?.tools?.speech ?? 'free',
    hideNames: room?.tools?.hideNames ?? false,
    reactions: room?.tools?.feedback?.enabled ?? false,
    permissions: d
      ? { ...d.permissions }
      : {
          move: true,
          role: true,
          swap: true,
          double: true,
          size: true,
          props: false,
          draw: false,
          background: false,
          warmup: true,
        },
  };
}
export const meetingName = (room: Snapshot) =>
  room.director?.title || (room.mode === 'individual' ? 'מפגש אישי' : 'מפגש קבוצתי');
