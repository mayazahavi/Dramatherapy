import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Art';
import { DramaLogo, Popup, SymbolIcon, type Session } from './FoyerParts';
import { checkInvite, type Availability } from './room';
import { Preflight } from './Preflight';
import './child-entrance.css';

function Portal({
  title,
  caption,
  children,
  help,
  equipment = false,
  back,
}: {
  title: string;
  caption?: string;
  children: ReactNode;
  help: string;
  equipment?: boolean;
  back?: () => void;
}) {
  const [show, setShow] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    setShow(false);
  }, [title]);
  return (
    <main className={'foyer-start foyer-portal child-portal' + (equipment ? ' child-prepare' : '')}>
      {back && (
        <button className="foyer-back" onClick={back}>
          חזרה
          <Icon name="left" />
        </button>
      )}
      <div className="child-content">
        <DramaLogo />
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {caption && <p className="child-caption">{caption}</p>}
        <div className="child-paper">{children}</div>
      </div>
      <footer className="foyer-footer">
        <button type="button" onClick={() => setShow(true)}>
          <SymbolIcon name="help" />
          עזרה
        </button>
      </footer>
      {show && (
        <Popup title="עזרה" close={() => setShow(false)}>
          <p>{help}</p>
          <p>אם עדיין צריך עזרה, אפשר לפנות למטפלת או למבוגר שסומכים עליו.</p>
          <button className="foyer-primary" onClick={() => setShow(false)}>
            הבנתי
          </button>
        </Popup>
      )}
    </main>
  );
}

function Status({
  title,
  message,
  children,
  help,
  wait,
}: {
  title: string;
  message: string;
  children?: ReactNode;
  help?: string;
  wait?: boolean;
}) {
  return (
    <Portal title={title} help={help ?? message}>
      <div className="child-status">
        {wait && (
          <div aria-hidden="true" className="child-dots">
            <i />
            <i />
            <i />
          </div>
        )}
        <p role="status">{message}</p>
        {children}
      </div>
    </Portal>
  );
}

function Join({ s, roomId }: { s: Session; roomId: string }) {
  const [name, setName] = useState('');
  const [preparing, prepare] = useState(false);
  const [invalidName, setInvalidName] = useState(false);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<Availability | 'checking'>('checking');
  const [delayed, setDelayed] = useState(false);
  const check = () => {
    s.setError('');
    setRevision((v) => v + 1);
    s.retry();
  };
  useEffect(() => {
    if (!s.online) {
      const timer = window.setTimeout(() => setDelayed(true), 1500);
      return () => window.clearTimeout(timer);
    }
    setDelayed(false);
    let active = true;
    setStatus('checking');
    void checkInvite(roomId).then((result) => {
      if (active) setStatus(result);
    });
    return () => {
      active = false;
    };
  }, [roomId, s.online, revision]);
  const changeLink = () => {
    s.home();
    // Open the form in the same render. A later hashchange would clear a freshly pasted link.
    history.replaceState(null, '', location.pathname + location.search + '#invite');
  };
  if (!s.online && !delayed && status === 'checking')
    return <Status title="בודקים את הקישור" message="עוד רגע…" wait />;
  if (!s.online || status === 'retry')
    return (
      <Status
        title="מנסים להתחבר מחדש"
        message="כדאי לבדוק את החיבור לאינטרנט ולנסות שוב."
        wait
      >
        <button className="foyer-primary" onClick={check}>
          <Icon name="reset" />
          ניסיון חוזר
        </button>
        <button className="foyer-quiet" onClick={s.home}>
          יציאה
        </button>
      </Status>
    );
  if (status === 'checking') return <Status title="בודקים את הקישור" message="עוד רגע…" wait />;
  if (status === 'invalid')
    return (
      <Status
        title="לא הצלחנו לפתוח את המפגש"
        message="נראה שהקישור לא תקף. כדאי לבדוק שזה הקישור האחרון שהמטפלת שלחה."
      >
        <button className="foyer-primary" onClick={changeLink}>
          <Icon name="link" />
          קישור אחר
        </button>
        <button className="foyer-quiet" onClick={s.home}>
          סגירה
        </button>
      </Status>
    );
  if (status === 'early')
    return (
      <Status
        title="המפגש עדיין לא התחיל"
        message="החדר עדיין לא פתוח לכניסה. אפשר לנסות שוב בעוד כמה רגעים."
        wait
      >
        <button className="foyer-primary" onClick={check}>
          <Icon name="reset" />
          ניסיון חוזר
        </button>
        <button className="foyer-quiet" onClick={s.home}>
          סגירה
        </button>
      </Status>
    );
  if (status === 'ended')
    return (
      <Status title="המפגש כבר הסתיים" message="הקישור הזה כבר לא פעיל. אפשר לסגור את החלון.">
        <button className="foyer-primary" onClick={s.home}>
          סגירה
        </button>
      </Status>
    );
  const clean = name
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .trim();
  if (preparing)
    return (
      <Portal
        title="מתכוננים למפגש"
        caption="אפשר לבדוק את הציוד ולבחור מה יופעל בכניסה"
        equipment
        help="לבדיקת התמונה או הקול לוחצים על המצלמה או המיקרופון. אם הדפדפן מבקש אישור, אפשר לאשר או להמשיך בלי הבדיקה. אף אחד בחדר לא רואה או שומע אותך עכשיו."
      >
        <Preflight
          child
          online={s.online}
          busy={s.busy}
          back={() => {
            prepare(false);
            s.setError('');
          }}
          start={async () => {
            const ok = await s.command({ op: 'join', roomId, name: clean });
            if (!ok) setRevision((v) => v + 1);
            return ok;
          }}
          alias={clean}
          cloud={s.mediaProfile === 'cloud'}
        />
        {s.error && <p role="alert">{s.error}</p>}
      </Portal>
    );
  return (
    <Portal
      title="מצטרפים למפגש"
      back={s.home}
      help="כותבים שם או כינוי שהמטפלת מכירה. בהמשך אפשר לבדוק מצלמה ומיקרופון, ואז לשלוח למטפלת בקשת כניסה."
    >
      <form
        className="child-join"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!clean) {
            setInvalidName(true);
            return;
          }
          prepare(true);
        }}
      >
        <label htmlFor="child-name">איך קוראים לך?</label>
        <div className="foyer-field">
          <SymbolIcon name="user" />
          <input
            id="child-name"
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            required
            dir="auto"
            value={name}
            placeholder="שם או כינוי"
            aria-invalid={invalidName}
            aria-describedby={invalidName ? 'child-name-error' : 'child-name-hint'}
            onChange={(event) => {
              setName(event.target.value);
              setInvalidName(false);
            }}
          />
        </div>
        {invalidName ? (
          <p id="child-name-error" role="alert">
            צריך לכתוב שם או כינוי כדי להמשיך.
          </p>
        ) : (
          <p id="child-name-hint">כדאי לבחור כינוי שהמטפלת תכיר. בהתנסות משתמשים בשם בדוי.</p>
        )}
        <button type="submit" className="foyer-primary">
          המשך להכנה למפגש
          <Icon name="left" />
        </button>
        <details className="child-privacy">
          <summary>מה רואים ושומעים?</summary>
          <p>לפני אישור הכניסה הקבוצה לא רואה או שומעת אותך. במפגש אפשר לכבות מצלמה ומיקרופון בכל רגע.</p>
          <p>בתחילת המפגש יכולה להופיע בקשה לסיכום זמני. אפשר לסרב ולהמשיך לשחק. הסיכום נמחק בסיום.</p>
        </details>
        <p className="child-approval">
          <SymbolIcon name="privacy" />
          המטפלת תאשר את הכניסה לחדר
        </p>
      </form>
    </Portal>
  );
}

export function ChildEntrance({ s }: { s: Session }) {
  const room = s.state;
  if (!room) {
    if (s.childLeft)
      return (
        <Status title="יצאת מהמפגש" message="כדי לחזור למפגש, אפשר לשלוח למטפלת בקשת כניסה חדשה.">
          <button className="foyer-primary" onClick={s.rejoin}>
            הצטרפות מחדש
            <Icon name="left" />
          </button>
          <button className="foyer-quiet" onClick={s.home}>
            סגירה
          </button>
        </Status>
      );
    return <Join s={s} roomId={s.childInvite ?? ''} />;
  }
  if (room.status === 'removed' || room.status === 'ended') {
    const ended = room.status === 'ended';
    return (
      <Status
        title={
          ended ? 'המפגש הסתיים' : s.childAdmitted ? 'החיבור למפגש הסתיים' : 'הכניסה למפגש לא אושרה'
        }
        message={
          ended
            ? s.childAdmitted
              ? 'תודה שהשתתפת. אפשר לסגור את החלון.'
              : 'המפגש נסגר בזמן ההמתנה. אפשר לסגור את החלון.'
            : s.childAdmitted
              ? 'אפשר לפנות למטפלת כדי לבדוק איך להמשיך.'
              : 'אפשר לשאול את המטפלת באיזה קישור להיכנס.'
        }
      >
        <button className="foyer-primary" onClick={s.home}>
          סגירה
        </button>
      </Status>
    );
  }
  const waiting = room.status === 'waiting';
  const leave = (
    <button className="foyer-quiet" disabled={s.busy} onClick={() => void s.exitChild()}>
      {waiting ? 'ביטול בקשת הכניסה' : 'יציאה מהמפגש'}
    </button>
  );
  if (!s.online)
    return (
      <Status
        title="מנסים להתחבר מחדש"
        message="החיבור לאינטרנט נקטע. כשיחזור החיבור נוכל להמשיך."
        wait
      >
        <button className="foyer-primary" onClick={s.retry}>
          <Icon name="reset" />
          ניסיון חוזר
        </button>
        {leave}
      </Status>
    );
  if (!waiting)
    return (
      <Status
        title="הכניסה אושרה"
        message="החדר ייפתח כאן כשהמטפלת תתחיל את המפגש."
        wait
      >
        {leave}
      </Status>
    );
  return (
    <Portal
      title="ממתינים לאישור"
      help="לפעמים למטפלת לוקח כמה דקות לפתוח את החדר. אין צורך לשלוח שוב את הבקשה. כדאי להשאיר את החלון הזה פתוח."
    >
      <div className="child-status">
        <div aria-hidden="true" className="child-dots">
          <i />
          <i />
          <i />
        </div>
        <p role="status">שלחנו למטפלת את הבקשה שלך. כשהיא תאשר, החדר ייפתח כאן.</p>
        {leave}
      </div>
    </Portal>
  );
}
