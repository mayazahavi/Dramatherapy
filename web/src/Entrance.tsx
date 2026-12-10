import { useState, useEffect, type FormEvent } from 'react';
import { invitation, secureDeployment, type useRoom } from './room';
import { Mark, Icon, Preview } from './Art';
type View = 'home' | 'login' | 'register' | 'new' | 'guide' | 'invite';
type Session = ReturnType<typeof useRoom>;
const allowed: View[] = ['home', 'login', 'register', 'new', 'guide', 'invite'];
function route(): View {
  const name = location.hash.slice(1) as View;
  return allowed.includes(name) ? name : 'home';
}
export function Entrance({ session: s }: { session: Session }) {
  const [page, setPage] = useState<View>(route),
    [link, setLink] = useState(''),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [key, setKey] = useState(''),
    [keyMode, setKeyMode] = useState(false),
    [name, setName] = useState(''),
    [mode, setMode] = useState('group'),
    [created, setCreated] = useState(false);
  const inv = invitation(),
    guest = inv.roomId && !inv.host,
    host = inv.host;
  const view = guest
    ? 'guest'
    : host && page !== 'register'
      ? 'cohost'
      : page === 'new' && !s.signedIn
        ? 'login'
        : page;
  const disabled = !s.online || s.busy;
  const clear = () => {
    setPassword('');
    setKey('');
    setKeyMode(false);
    setLink('');
    s.setError('');
  };
  function navigate(next: View) {
    clear();
    setCreated(false);
    if (!host || (next === 'home' && !inv.roomId))
      history.pushState(
        null,
        '',
        location.pathname + location.search + (next !== 'home' ? '#' + next : ''),
      );
    setPage(next);
  }
  useEffect(() => {
    const onHash = () => {
      setPassword('');
      setKey('');
      setCreated(false);
      setKeyMode(false);
      setLink('');
      setPage(route());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (disabled) return;
    const credential = keyMode ? key.trim() : { username: username.trim(), password };
    if (view === 'invite') {
      try {
        const url = new URL(link.trim());
        if (
          url.origin !== location.origin ||
          url.pathname !== location.pathname ||
          url.username ||
          url.password ||
          url.search ||
          !/^#join=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(url.hash)
        )
          throw new Error();
        s.setError('');
        setLink('');
        location.hash = url.hash;
      } catch {
        s.setError('צריך להדביק קישור משתתף שקיבלתם ממנחה בסטודיו הזה.');
      }
      return;
    }
    if (view === 'register') {
      if (
        await s.command({
          op: 'registerStaff',
          credential: {
            invitation: key.trim(),
            username: username.trim(),
            password,
          },
        })
      ) {
        navigate('login');
        setCreated(true);
      }
    } else if (view === 'login') {
      if (await s.command({ op: 'signIn', credential })) navigate('home');
    } else if (view === 'cohost') {
      if (
        await s.command({
          op: 'joinHost',
          roomId: inv.roomId,
          invitation: inv.code,
          name,
          credential,
        })
      )
        clear();
    } else if (view === 'guest') await s.command({ op: 'join', roomId: inv.roomId, name });
    else if (view === 'new') {
      if (await s.command({ op: 'create', name, mode, seed: false }))
        history.replaceState(null, '', location.pathname);
    }
  }
  const login = view === 'login' || view === 'cohost',
    account = view === 'register';
  const submitText =
    view === 'invite'
      ? 'המשך לבחירת כינוי'
      : account
        ? 'הפעלת חשבון'
        : view === 'guest'
          ? 'בקשת כניסה'
          : view === 'cohost'
            ? 'כניסה כמנחה נוסף'
            : view === 'new'
              ? 'פתיחת חדר'
              : 'התחברות';
  const title =
    view === 'invite'
      ? 'הצטרפות למפגש'
      : account
        ? 'הפעלת חשבון מנחה'
        : view === 'guest'
          ? 'הזמנה למפגש'
          : view === 'cohost'
            ? 'הצטרפות כמנחה נוסף'
            : view === 'new'
              ? 'מפגש חדש'
              : 'התחברות למנחים';
  return (
    <>
      <main className={'landing view-' + view}>
        {!guest && !host && view !== 'home' && (
          <nav className="return-nav" aria-label="תפריט ראשי">
            <button onClick={() => navigate('home')}>
              <Icon name="left" />
              חזרה לסטודיו
            </button>
          </nav>
        )}
        <section className="entrance">
          {view !== 'guide' && <Mark />}
          {view === 'home' ? (
            <>
              <h1>{s.signedIn ? 'המפגשים שלי' : 'במה משותפת'}</h1>
              <p>
                {s.signedIn ? 'מפגש פרטני או קבוצתי, עם מנחה אחד או שניים' : 'מרחב לפסיכודרמה מרחוק'}
              </p>
              <div className="home-actions">
                <button className="primary wide" onClick={() => navigate(s.signedIn ? 'new' : 'login')}>
                  <Icon name={s.signedIn ? 'plus' : 'people'} />
                  {s.signedIn ? 'מפגש חדש' : 'כניסת מנחים'}
                </button>
                <button className="wide join-action" onClick={() => navigate('invite')}>
                  <Icon name="link" />
                  הצטרפות למפגש
                </button>
              </div>
              <nav className="quick-links" aria-label="תפריט ראשי">
                {!secureDeployment && (
                  <button
                    disabled={disabled}
                    onClick={() => s.command({ op: 'create', name: 'מנחה', seed: true })}
                  >
                    <Icon name="play" />
                    פתיחת הדגמה
                  </button>
                )}
                <button onClick={() => navigate('guide')}>
                  <Icon name="guide" />
                  מדריך למפגש
                </button>
                {s.signedIn && (
                  <button
                    onClick={async () => {
                      if (await s.command({ op: 'signOut' })) navigate('home');
                    }}
                  >
                    התנתקות
                  </button>
                )}
              </nav>
            </>
          ) : view === 'guide' ? (
            <>
              <h1>ניהול מפגש</h1>
              <div className="guide">
                <h2>לפני הכניסה</h2>
                <p>
                  נכנסים לחשבון, פותחים חדר ושולחים קישור למשתתפים. למנחה נוסף יש קישור נפרד וחשבון משלו.
                </p>
                <h2>מהמעגל לבמה</h2>
                <p>
                  מאשרים כל משתתף בנפרד. במפגש קבוצתי מעלים שני משתתפים לבמה ולוחצים על התחלת תרגיל. אפשר
                  לשנות את התפקידים ולאשר בקשת חילוף.
                </p>
                <h2>יציאה והשהיה</h2>
                <p>
                  כל עוד יש מנחה פעיל, הקבוצה יכולה להמשיך. ביציאת המנחה האחרון המפגש מושהה. סיום המפגש
                  סוגר את החדר לכולם.
                </p>
              </div>
              {!secureDeployment && (
                <p className="guide-note">
                  בהדגמה אפשר להציג את הפנים על אחת משלוש הדמויות. המצלמה כבויה בכניסה והתמונה נשארת
                  אצלך, בלי שמע או שידור.
                </p>
              )}
            </>
          ) : (
            <form onSubmit={submit}>
              <h1>{title}</h1>
              {view === 'invite' && (
                <label>
                  קישור ההזמנה מהמנחה
                  <input
                    dir="ltr"
                    required
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={512}
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="הדביקו כאן את הקישור"
                  />
                </label>
              )}
              {view === 'guest' && <p>בוחרים כינוי וממתינים לאישור של המנחה.</p>}
              {account && <p>להפעלה ראשונה צריך קוד הזמנה אישי מצוות הפרויקט.</p>}
              {host && login && <p>כדי להנחות יחד יש להתחבר לחשבון נפרד מהמנחה שפתח את החדר.</p>}
              {created && (
                <p role="status" className="success">
                  החשבון הופעל. אפשר להתחבר.
                </p>
              )}
              {(view === 'new' || view === 'guest' || view === 'cohost') && (
                <label>
                  כינוי
                  <input
                    dir="auto"
                    required
                    autoComplete="off"
                    maxLength={32}
                    placeholder="שם להצגה במפגש"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              {view === 'new' && (
                <label>
                  סוג מפגש
                  <select value={mode} onChange={(e) => setMode(e.target.value)}>
                    <option value="group">קבוצתי</option>
                    <option value="individual">פרטני</option>
                  </select>
                </label>
              )}
              {(account || (login && keyMode)) && (
                <label>
                  {account ? 'קוד הזמנה' : 'מפתח מנחה מקומי'}
                  <input
                    dir="auto"
                    type="password"
                    autoComplete="off"
                    required
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                  />
                </label>
              )}
              {(account || (login && !keyMode)) && (
                <>
                  <label>
                    שם משתמש
                    <input
                      dir="auto"
                      required
                      autoComplete="username"
                      maxLength={48}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                    />
                  </label>
                  <label>
                    סיסמה
                    <input
                      dir="auto"
                      type="password"
                      maxLength={128}
                      minLength={account ? 12 : undefined}
                      required
                      autoComplete={account ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  {account && (
                    <small>שם משתמש בן 3 עד 48 תווים ללא רווחים. לסיסמה דרושים לפחות 12 תווים.</small>
                  )}
                </>
              )}
              <button className="primary wide" disabled={disabled}>
                {submitText}
                <Icon name="left" />
              </button>
              <div className="form-links">
                {login && (
                  <button className="plain" type="button" onClick={() => navigate('register')}>
                    הפעלת חשבון מנחה
                  </button>
                )}
                {login && (
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      setKeyMode(!keyMode);
                      setPassword('');
                      setKey('');
                      s.setError('');
                    }}
                  >
                    {keyMode ? 'כניסה עם סיסמה' : 'כניסה עם מפתח'}
                  </button>
                )}
                {!login && (guest || account) && (
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      if (guest) {
                        s.home();
                      } else navigate(account ? 'login' : 'home');
                    }}
                  >
                    חזרה
                  </button>
                )}
              </div>
            </form>
          )}
        </section>
        {view === 'guide' && <Preview />}
        <div className="dev">
          <Icon name="lock" />
          סביבת תרגול לצוות בלבד. אין להזין פרטי מטופלים.
          {view !== 'home' && s.mediaProfile === 'cloud' && (
            <span>האודיו והווידאו בחדר צוות עוברים דרך LiveKit Cloud.</span>
          )}
        </div>
      </main>
    </>
  );
}
