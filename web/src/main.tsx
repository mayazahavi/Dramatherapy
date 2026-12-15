import { createRoot } from 'react-dom/client';
import { lazy, Suspense, type ReactNode } from 'react';
import { useRoom } from './room';
import { Mark } from './Art';
import './style.css';
import './theatre.css';
import { Entrance } from './Entrance';
import { ChildEntrance } from './ChildEntrance';

function unavailable() {
  return {
    default: () => (
      <Notice title="לא הצלחנו לטעון את החדר">
        <p>בדקו את החיבור ונסו לטעון את המפגש שוב.</p>
        <button className="primary" onClick={() => location.reload()}>
          טעינה מחדש
        </button>
      </Notice>
    ),
  };
}
const TherapistWorkspace = lazy(() =>
  import('./TherapistWorkspace')
    .then((module) => ({ default: module.TherapistWorkspace }))
    .catch(unavailable),
);
const ChildWorkspace = lazy(() =>
  import('./ChildWorkspace').then((module) => ({ default: module.ChildWorkspace })).catch(unavailable),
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
  const closed = r?.status === 'ended' || r?.status === 'removed';
  const childEntry = r
    ? !r.isHost && (closed || r.status === 'waiting' || !r.started)
    : s.childInvite !== null && !s.signedIn;
  if (s.incompatibleServer && !r) {
    return (
      <Notice title="גרסת החדר וגרסת השרת לא תואמות">
        <p role="alert">כדי שהמסירה והעלייה לבמה יעבדו, צריך להפעיל מחדש את שרת הפיתוח.</p>
        <p>אחרי שכל המפגשים נסגרו, עוצרים את ההרצה במסוף ומפעילים שוב מאותו ענף עם <bdi dir="ltr">npm run dev</bdi>.</p>
        <button className="primary" onClick={() => location.reload()}>בדיקה חוזרת</button>
      </Notice>
    );
  }
  if (childEntry) return <ChildEntrance key={r?.roomId ?? s.childInvite} s={s} />;
  return (
    <>
      {!s.online && !r && (
        <div className="offline-bar" role="status">
          מתחברים לשרת…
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
      {!r || (r.isHost && !r.started && !closed) ? (
        <Entrance session={s} />
      ) : closed ? (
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
      ) : (
        <Suspense
          fallback={
            <div className="notice" role="status">
              טוענים את חדר המפגש…
            </div>
          }
        >
          {r.isHost ? (
            <TherapistWorkspace s={s} r={r} key={r.roomId} />
          ) : (
            <ChildWorkspace s={s} r={r} key={r.roomId} />
          )}
        </Suspense>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
