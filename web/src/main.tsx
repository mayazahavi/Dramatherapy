import { createRoot } from 'react-dom/client';
import { lazy, Suspense, type ReactNode } from 'react';
import { useRoom } from './room';
import { Mark } from './Art';
import './style.css';
import './theatre.css';
import { Entrance } from './Entrance';
const TherapistWorkspace = lazy(() =>
  import('./TherapistWorkspace')
    .then((module) => ({ default: module.TherapistWorkspace }))
    .catch(() => ({
      default: () => (
        <Notice title="לא הצלחנו לטעון את החדר">
          <p>בדקו את החיבור ונסו לטעון את המפגש שוב.</p>
          <button className="primary" onClick={() => location.reload()}>
            טעינה מחדש
          </button>
        </Notice>
      ),
    })),
);

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="notice">
      <Mark />
      <h1>{title}</h1>
      {children}
    </main>
  );
}
function App() {
  const s = useRoom(),
    r = s.state;
  return (
    <>
      {!s.online && !r && (
        <div className="offline-bar" role="status">
          מתחברים לשרת המקומי…
        </div>
      )}
      {s.error && (
        <div className="alert" role="alert">
          {s.error}
          <button className="plain compact" onClick={() => s.setError('')}>
            סגירה
          </button>
        </div>
      )}
      {!r || (r.isHost && !r.started && r.status !== 'ended' && r.status !== 'removed') ? (
        <Entrance session={s} />
      ) : r.status === 'waiting' ? (
        <Notice title="ממתינים לאישור">
          <p>{s.online ? 'הבקשה נשלחה למנחה. החדר ייפתח כאן אחרי האישור.' : 'מנסים לחדש את החיבור…'}</p>
          <button
            disabled={!s.online}
            onClick={async () => {
              if (await s.command({ op: 'leave' })) s.home();
            }}
          >
            ביטול הבקשה
          </button>
        </Notice>
      ) : r.status === 'ended' || r.status === 'removed' ? (
        <Notice title={r.status === 'ended' ? 'המפגש הסתיים' : 'הכניסה לחדר נסגרה'}>
          <p>
            {r.status === 'ended'
              ? 'החדר נסגר לכל המשתתפים וקישורי ההזמנה בוטלו.'
              : 'הכניסה לא אושרה או שהחיבור לחדר הסתיים.'}
          </p>
          <button className="primary" onClick={s.home}>
            חזרה למסך הבית
          </button>
        </Notice>
      ) : !r.started ? (
        <Notice title="הכניסה אושרה">
          <p>ממתינים לתחילת המפגש.</p>
          <button
            onClick={async () => {
              if (await s.command({ op: 'leave' })) s.home();
            }}
          >
            יציאה מהמפגש
          </button>
        </Notice>
      ) : (
        <Suspense
          fallback={
            <div className="notice" role="status">
              טוענים את חדר המפגש…
            </div>
          }
        >
          <TherapistWorkspace s={s} r={r} key={r.roomId} />
        </Suspense>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
