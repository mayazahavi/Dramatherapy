import { lazy, Suspense, useState, useEffect, type FormEvent } from 'react';
import { Icon } from './Art';
import { invitation, secureDeployment } from './room';
import { DramaLogo, SymbolIcon, Profile, Popup, type Session } from './FoyerParts';
import { DurationField, MeetingSetup, type Screen } from './MeetingSetup';
import { resetDevices } from './devices';
import './entrance.css';
import { SecurityAdminWorkspace } from './SecurityAdmin';
import { AdminWorkspace, AccountLink, Calendar, PasswordChange } from './Operations';
const Preview = lazy(() =>
  import('./Preview').catch(() => ({
    default: () => <p role="status">התצוגה לא נטענה. אפשר להמשיך להשתמש בעזרה או לרענן את הדף.</p>,
  })),
);

type Front = 'home' | 'login' | 'invite' | 'key' | 'activate';
type Dialog = 'password' | 'calendar' | 'history' | 'accessibility' | 'help' | 'privacy' | 'profile' | 'cancel' | 'logout' | 'guide' | 'demo' | null;
function front(): Front {
  const hash = location.hash.slice(1);
  if (!secureDeployment && hash === 'dev-key') return 'key';
  if (!secureDeployment && hash === 'dev-activate') return 'activate';
  return hash === 'login' || hash === 'invite' ? hash : 'home';
}
function Start({
  session: s,
  open,
  ready,
}: {
  session: Session;
  open: (d: Dialog) => void;
  ready: (secondary: boolean) => void;
}) {
  const [page, setPage] = useState(front);
  const [reset, setReset] = useState(false),
    [changed, setChanged] = useState(false);
  const [name, setName] = useState(''),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [key, setKey] = useState(''),
    [enrollmentCode, setEnrollmentCode] = useState(''),
    [enroll, setEnroll] = useState(false),
    [link, setLink] = useState('');
  const [visible, show] = useState(false),
    [created, setCreated] = useState(false);
  const inv = invitation(),
    host = inv.host;
  const view = s.managed && (page === 'activate' || page === 'key')
    ? 'login'
    : host && page !== 'activate' && page !== 'key' ? 'cohost' : page;
  useEffect(() => {
    if (view === 'login' && s.testEmail) setUsername((value) => value || s.testEmail);
  }, [view, s.testEmail]);
  const disabled = !s.online || s.busy;
  const clear = () => {
    setPassword('');
    setKey('');
    setEnrollmentCode('');
    setEnroll(false);
    show(false);
    setLink('');
    setCreated(false);
    setReset(false);
    setChanged(false);
    s.setError('');
  };
  function navigate(page: Front) {
    clear();
    if (page === 'home') {
      setName('');
      setUsername('');
    }
    if (!host)
      history.pushState(
        null,
        '',
        location.pathname +
          location.search +
          { login: '#login', invite: '#invite', home: '', key: '#dev-key', activate: '#dev-activate' }[
            page
          ],
      );
    setPage(page);
  }
  useEffect(() => {
    const onHash = () => {
      clear();
      setPage(front());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (disabled) return;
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
          throw Error();
        clear();
        location.hash = url.hash;
      } catch {
        s.setError('קישור ההזמנה אינו תקין. יש להדביק את קישור המשתתפים המלא שקיבלתם מהמטפלת.');
      }
      return;
    }
    if (view === 'activate') {
      if (
        await s.command({
          op: 'registerStaff',
          credential: { invitation: key.trim(), username: username.trim(), password },
        })
      ) {
        navigate('login');
        setCreated(true);
      }
      return;
    }
    const credential = view === 'key' ? key.trim() : { username: username.trim(), password };
    if (host && !s.managed && !name.trim()) return;
    const ok = s.hardened
      ? await s.passkeyLogin({ username: username.trim(), password, siteKey: key.trim(),
          ...(enroll ? { enrollmentCode: enrollmentCode.trim() } : {}) },
          host ? { roomId: inv.roomId, invitation: inv.code, name: name.trim() } : undefined)
      : await s.command(
          host
            ? { op: 'joinHost', roomId: inv.roomId, invitation: inv.code, name: name.trim(), credential }
            : { op: 'signIn', credential },
        );
    show(false);
    setPassword('');
    setKey('');
    setEnrollmentCode('');
    if (ok) {
      clear();
      history.replaceState(null, '', location.pathname);
      ready(host);
    }
  }
  const activating = view === 'activate',
    useKey = view === 'key',
    isInvite = view === 'invite';
  const title = isInvite
    ? 'הצטרפות למפגש'
    : activating
      ? 'הפעלת חשבון מנחה'
      : host
        ? 'הצטרפות כמטפלת נוספת'
        : useKey
          ? 'כניסה עם מפתח'
          : s.managed || s.hardened ? 'כניסת צוות' : 'כניסת מטפלת';
  const action = isInvite
    ? 'המשך לבחירת כינוי'
    : s.hardened ? (enroll ? 'רישום Passkey וכניסה' : 'אימות באמצעות Passkey')
    : activating
      ? 'הפעלת חשבון'
      : host
        ? 'כניסה כמטפלת נוספת'
        : 'התחברות';
  const back = () => {
    if (host && !activating && !useKey) {
      clear();
      setName('');
      setUsername('');
      s.home();
      setPage('home');
    } else navigate(useKey || activating ? 'login' : 'home');
  };
  return (
    <main className={'foyer-start foyer-portal ' + (view === 'home' ? 'foyer-home' : 'foyer-entry')}>
      {view === 'home' ? (
        <>
          <div className="foyer-welcome">
            <DramaLogo />
            <h1>{s.managed ? 'במה משותפת' : 'פסיכודרמה מרחוק'}</h1>
            <div className="foyer-branches">
              <button
                className="foyer-primary"
                aria-labelledby="staff-entry"
                aria-describedby="staff-action"
                onClick={() => navigate('login')}
              >
                <SymbolIcon name="user" />
                <span>
                  <span id="staff-entry">{s.managed || s.hardened ? 'כניסת צוות' : 'כניסת מטפלות'}</span>
                  <small id="staff-action">{s.managed ? 'ניהול חשבונות ומפגשים' : 'פתיחת חדר והזמנת הקבוצה'}</small>
                </span>
                <Icon name="left" />
              </button>
              <button
                className="foyer-secondary"
                aria-labelledby="guest-entry"
                aria-describedby="guest-action"
                onClick={() => navigate('invite')}
              >
                <Icon name="people" />
                <span>
                  <span id="guest-entry">הצטרפות למפגש</span>
                  <small id="guest-action">יש לי קישור מהמטפלת</small>
                </span>
                <Icon name="left" />
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <button className="foyer-back" onClick={back}>
            חזרה
            <Icon name="left" />
          </button>
          <div className="foyer-entry-content">
            <DramaLogo />
            <h1>{title}</h1>
            <p>
              {isInvite
                ? 'הדביקו את הקישור שהמטפלת שלחה לכם'
                : activating
                  ? 'להפעלה נדרש קוד אישי מצוות הפיתוח'
                  : host
                    ? 'היכנסי עם החשבון שלך כדי להצטרף למטפלת שכבר בחדר'
                    : useKey
                      ? 'לצוות הפיתוח בלבד'
                      : 'יש להיכנס עם כתובת הדוא״ל והסיסמה שלך'}
            </p>
            <form className="foyer-form" onSubmit={submit} aria-busy={s.busy}>
              {created && <p role="status">החשבון הופעל. אפשר להתחבר.</p>}
              {changed && <p role="status">הסיסמה עודכנה. אפשר להתחבר עם הסיסמה החדשה.</p>}
              {isInvite ? (
                <label className="foyer-field">
                  <Icon name="link" />
                  <input
                    dir="ltr"
                    required
                    autoComplete="off"
                    maxLength={512}
                    spellCheck={false}
                    placeholder="קישור ההזמנה מהמנחה"
                    aria-label="קישור ההזמנה מהמנחה"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                  />
                </label>
              ) : (
                <>
                  {host && !s.managed && !activating && (
                    <label className="foyer-field">
                      <SymbolIcon name="user" />
                      <input
                        required
                        maxLength={32}
                        placeholder="כינוי"
                        aria-label="כינוי"
                        autoComplete="off"
                        dir="auto"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                  )}
                  {s.hardened && !useKey && !activating && (
                    <label className="foyer-field">
                      <Icon name="lock" />
                      <input aria-label="מפתח גישה לצוות" placeholder="מפתח גישה לצוות"
                        type="password" required dir="ltr" autoComplete="off" maxLength={43}
                        value={key} onChange={e => setKey(e.target.value)} />
                    </label>
                  )}
                  {(useKey || activating) && (
                    <label className="foyer-field">
                      <Icon name="lock" />
                      <input
                        aria-label={activating ? 'קוד הזמנה' : 'מפתח מנחה מקומי'}
                        placeholder={activating ? 'קוד הזמנה' : 'מפתח מנחה מקומי'}
                        type="password"
                        required
                        dir="ltr"
                        autoComplete="off"
                        value={key}
                        onChange={(e) => setKey(e.target.value)}
                      />
                    </label>
                  )}
                  {!useKey && (
                    <>
                      <label className="foyer-field">
                        <SymbolIcon name="mail" />
                        <input
                          dir="auto"
                          aria-label="כתובת דוא״ל"
                          placeholder="כתובת דוא״ל"
                          type="text"
                          inputMode="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          required
                          autoComplete="username"
                          maxLength={254}
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                        />
                      </label>
                      <div className="foyer-field">
                        <Icon name="lock" />
                        <input
                          aria-label="סיסמה"
                          placeholder="סיסמה"
                          dir="auto"
                          type={visible ? 'text' : 'password'}
                          required
                          minLength={activating ? 12 : undefined}
                          maxLength={128}
                          autoComplete={activating ? 'new-password' : 'current-password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          className="foyer-reveal"
                          aria-label={visible ? 'הסתרת סיסמה' : 'הצגת סיסמה'}
                          aria-pressed={visible}
                          onClick={() => show(!visible)}
                        >
                          <SymbolIcon name={visible ? 'hidden' : 'eye'} />
                        </button>
                      </div>
                      {s.hardened && !activating && (
                        <>
                          <p>לאחר אימות הסיסמה והמפתח, אשרו כניסה באמצעות נעילת המכשיר, טביעת אצבע או זיהוי פנים.</p>
                          <label className="foyer-passkey-enroll">
                            <input type="checkbox" checked={enroll} onChange={e => {
                              setEnroll(e.target.checked);
                              setEnrollmentCode('');
                            }} />
                            רישום Passkey לראשונה או לאחר החלפת מכשיר
                          </label>
                          {enroll && <small>לחשבון חדש או לאחר איפוס מלא: בחרו סיסמה חדשה (לפחות 12 תווים). לחשבון קיים: הזינו את הסיסמה הקיימת.</small>}
                          {enroll && (
                            <label className="foyer-field">
                              <Icon name="lock" />
                              <input aria-label="קוד רישום אישי" placeholder="קוד רישום אישי ממנהל המערכת"
                                type="password" dir="ltr" autoComplete="off"
                                required maxLength={43} value={enrollmentCode}
                                onChange={e => setEnrollmentCode(e.target.value)} />
                            </label>
                          )}
                        </>
                      )}
                      {activating && <small>יש לבחור סיסמה באורך 12 תווים לפחות.</small>}
                      {!secureDeployment && view === 'login' && s.testEmail && username === s.testEmail && (
                        <small>סיסמת הבדיקה נמצאת בתיקיית הפרויקט בקובץ <bdi dir="ltr">.local/test-facilitator-password</bdi></small>
                      )}
                    </>
                  )}
                </>
              )}
              {(view === 'login' || view === 'cohost') && (
                <button
                  type="button"
                  className="foyer-forgot"
                  onClick={() => {
                    clear();
                    setReset(true);
                  }}
                >
                  שכחתי סיסמה
                </button>
              )}
              <button
                className="foyer-primary"
                disabled={disabled || (host && !s.managed && !activating && !name.trim())}
              >
                {s.busy ? 'רק רגע…' : action}
                <Icon name="left" />
              </button>
            </form>
            {reset && (
              <Popup title="שחזור סיסמה" close={clear}>
                {!s.localRecovery ? (
                  <p>
                    יש לפנות למנהל המערכת לאימות זהות ולשחזור גישה, כולל רישום Passkey מחדש במידת הצורך. אין לשלוח סיסמה או קוד בקבוצה.
                  </p>
                ) : (
                  <>
                    <p>
                      לשחזור בסביבת הפיתוח המקומית נדרש קוד חד פעמי ממנהל המערכת לאחר אימות זהות. הקוד
                      תקף לעשר דקות.
                    </p>
                    <form
                      className="foyer-recovery"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (disabled) return;
                        const data = new FormData(e.currentTarget);
                        if (
                          await s.command({
                            op: 'resetPassword',
                            credential: {
                              username: username.trim(),
                              code: String(data.get('code')).trim(),
                              password: String(data.get('newPassword')),
                            },
                          })
                        ) {
                          clear();
                          setChanged(true);
                        }
                      }}
                    >
                      <label>
                        כתובת דוא״ל
                        <input
                          required
                          value={username}
                          maxLength={254}
                          autoComplete="username"
                          dir="auto"
                          onChange={(e) => setUsername(e.target.value)}
                        />
                      </label>
                      <label>
                        קוד שחזור
                        <input
                          name="code"
                          type="password"
                          dir="ltr"
                          maxLength={256}
                          required
                          autoComplete="one-time-code"
                        />
                      </label>
                      <label>
                        סיסמה חדשה
                        <input
                          name="newPassword"
                          type="password"
                          minLength={12}
                          maxLength={128}
                          required
                          dir="ltr"
                          autoComplete="new-password"
                        />
                      </label>
                      <small>יש לבחור סיסמה באורך 12 תווים לפחות.</small>
                      {s.error && <p role="alert">{s.error}</p>}
                      <button className="foyer-primary" disabled={disabled}>
                        עדכון סיסמה
                      </button>
                    </form>
                  </>
                )}
              </Popup>
            )}
          </div>
        </>
      )}
      <footer className="foyer-footer">
        <button onClick={() => open('help')}>
          <SymbolIcon name="help" />
          עזרה
        </button>
        {s.managed && <button onClick={() => open('accessibility')}>נגישות</button>}
        <button onClick={() => open('privacy')}>
          <SymbolIcon name="privacy" />
          מדיניות פרטיות
        </button>
        {!secureDeployment && !s.managed && view === 'home' && (
          <button
            disabled={disabled}
            onClick={() => {
              if (s.demoMediaAvailable) open('demo');
              else void s.command({ op: 'create', seed: true, name: 'מנחה' });
            }}
          >
            <Icon name="play" />
            <span>פתיחת הדגמה</span>
            {s.mediaProfile === 'off' && <small aria-hidden="true">ללא שידור</small>}
          </button>
        )}
        {!secureDeployment && !s.managed && (view === 'login' || view === 'cohost') && (
          <details className="foyer-devtools">
            <summary>כלי פיתוח</summary>
            <div>
              <button onClick={() => navigate('key')}>כניסה עם מפתח</button>
              <button onClick={() => navigate('activate')}>הפעלת חשבון מנחה</button>
            </div>
          </details>
        )}
      </footer>
    </main>
  );
}

export function Entrance({ session: s }: { session: Session }) {
  const room = s.state;
  const [accountLink, setLink] = useState(() => {
    const hash = new URLSearchParams(location.hash.slice(1));
    const purpose = hash.has('activate') ? 'activate' : hash.has('reset') ? 'reset' : '';
    return purpose ? {purpose,token:hash.get(purpose) || ''} : null;
  });
  useEffect(() => {
    if (accountLink) history.replaceState(null,'',location.pathname);
  }, [accountLink]);
  const [view, setView] = useState<Screen>(() => (room?.isHost ? 'invitation' : 'dashboard'));
  const [popup, open] = useState<Dialog>(null),
    [alias, setAlias] = useState(() => room?.people.find((p) => p.id === room.selfId)?.name || 'מטפלת');
  const allowed = s.signedIn || !!room?.isHost;
  const [demoDuration, setDemoDuration] = useState(0);
  async function beginDemo(demoMedia: boolean) {
    if (await s.command({ op: 'create', seed: true, name: 'מנחה', demoMedia, duration: demoDuration })) open(null);
  }
  useEffect(() => {
    const me = room?.people.find((p) => p.id === room.selfId);
    if (me) setAlias(me.name);
  }, [room?.roomId]);
  const processing = !!room && room.isHost && !room.started;
  const go = (page: Screen) => {
    s.setError('');
    setView(page);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const logout = async () => {
    if (processing && !(await s.command({ op: 'leave' }))) return;
    if (!processing && !(await s.command({ op: 'signOut' }))) return;
    resetDevices();
    s.home();
    setAlias('מטפלת');
    go('dashboard');
    open(null);
  };
  const cancel = async () => {
    if (!(await s.command({ op: 'end' }))) return;
    s.home();
    go('dashboard');
    open(null);
  };
  useEffect(() => {
    if (!allowed) {
      setView('dashboard');
      setAlias('מטפלת');
      open(null);
      resetDevices();
    }
  }, [allowed]);
  useEffect(() => { if (s.staff) setAlias(s.staff.name); }, [s.staff]);
  if (s.securityAdmin && s.signedIn) return <SecurityAdminWorkspace s={s} />;
  if (s.staff?.role === 'admin') return <AdminWorkspace s={s} staff={s.staff} />;
  if (accountLink && !allowed) return <AccountLink s={s} link={accountLink} done={() => {
    // The login form reads the hash on mount. A deferred hashchange can
    // otherwise clear credentials filled immediately by a password manager.
    history.replaceState(null, '', location.pathname + location.search + '#login');
    setLink(null);
  }} />;
  return (
    <>
      {!allowed ? (
        <Start
          session={s}
          open={open}
          ready={(secondary) => go(secondary ? 'equipment' : 'dashboard')}
        />
      ) : (
        <main
          className={
            'foyer-start foyer-admin ' + (view === 'dashboard' ? 'foyer-overview' : 'foyer-setup')
          }
        >
          <aside className="foyer-sidebar">
            <DramaLogo />
            <nav aria-label="תפריט מטפלת">
              <button
                aria-current={view === 'dashboard' ? 'page' : undefined}
                onClick={() => go('dashboard')}
              >
                <SymbolIcon name="home" />
                עמוד הבית
              </button>
              <button
                aria-current={view === 'details' || view === 'permissions' ? 'page' : undefined}
                onClick={() => go('details')}
              >
                <Icon name="plus" />
                {processing ? 'עריכת מפגש' : 'יצירת מפגש חדש'}
              </button>
              {secureDeployment && !s.managed && s.signedIn && !room && view === 'dashboard' && (
                <button disabled={!s.online || s.busy} onClick={() => open('demo')}>
                  <Icon name="play" />
                  פתיחת הדגמה
                </button>
              )}
              {processing && (
                <button
                  aria-current={view === 'invitation' || view === 'equipment' ? 'page' : undefined}
                  onClick={() => go('invitation')}
                >
                  <SymbolIcon name="calendar" />
                  המפגש שלי
                </button>
              )}
              {s.staff && !room && <>
                <button onClick={() => open('calendar')}><SymbolIcon name="calendar" />יומן מפגשים</button>
                <button onClick={() => open('history')}><SymbolIcon name="calendar" />היסטוריית מפגשים</button>
                <button onClick={() => open('password')}><SymbolIcon name="privacy" />שינוי סיסמה</button>
              </>}
              <button onClick={() => open('profile')}>
                <SymbolIcon name="gear" />
                הגדרות אישיות
              </button>
              <button onClick={() => open('guide')}>
                <SymbolIcon name="help" />
                עזרה והדרכה
              </button>
              <button onClick={() => (processing ? open('logout') : void logout())}>
                <Icon name="exit" />
                התנתקות
              </button>
            </nav>
          </aside>
          <div className="foyer-admin-work">
            {view !== 'dashboard' ? (
              <button className="foyer-back" onClick={() => go('dashboard')}>
                חזרה לעמוד הבית
                <Icon name="left" />
              </button>
            ) : (
              <button className="foyer-account" onClick={() => open('profile')}>
                <SymbolIcon name="user" />
                <bdi>{alias}</bdi>
                <SymbolIcon name="chevron" />
              </button>
            )}
            <MeetingSetup
              key={
                (room?.roomId || 'new') +
                (view === 'details' || view === 'permissions' ? '-edit' : '-view')
              }
              session={s}
              page={view}
              go={go}
              alias={alias}
              setAlias={setAlias}
              cancel={() => open('cancel')}
            />
          </div>
        </main>
      )}
      {popup === 'profile' && (
        <Profile initial={alias} set={setAlias} close={() => open(null)} session={s} />
      )}
      {popup && popup !== 'profile' && (
        <Popup
          close={() => open(null)}
          title={
            {
              calendar: 'יומן מפגשים',
              history: 'היסטוריית מפגשים',
              accessibility: 'נגישות',
              password: 'שינוי סיסמה',
              help: 'עזרה',
              guide: 'עזרה והדרכה',
              privacy: 'מדיניות פרטיות',
              demo: 'פתיחת הדגמה',
              logout: 'יציאה מהחדר והתנתקות',
              cancel: 'ביטול המפגש',
            }[popup]
          }
        >
          {(popup === 'help' || popup === 'guide') && (
            <Suspense fallback={<p role="status">טוענים תצוגה מקדימה…</p>}>
              <Preview />
            </Suspense>
          )}
          {popup === 'accessibility' ? (
            <p>אפשר לעבור בין הפעולות באמצעות Tab, לבחור באמצעות Enter ולסגור חלון באמצעות Esc. אפשר להגדיל טקסט מהתפריט בדפדפן. ניתן להשתתף גם ללא שימוש במחוות.</p>
          ) : popup === 'password' ? <PasswordChange /> :
            popup === 'calendar' || popup === 'history' ? (
              s.staff && <Calendar staff={s.staff} s={s} past={popup==='history'} opened={() => {open(null);go('invitation')}} />
            ) : popup === 'demo' ? (
            <>
              <form className="foyer-demo-options" onSubmit={e => e.preventDefault()}>
                <DurationField demo minutes={demoDuration} change={setDemoDuration} />
                {s.demoMediaAvailable && <>
                <button className="foyer-primary" aria-describedby="call-hint" disabled={!s.online || s.busy} type="button" onClick={e => {
                  if (e.currentTarget.form?.reportValidity()) void beginDemo(true);
                }}>
                  הדגמה עם שמע ווידאו
                </button>
                <p id="call-hint">
                  {s.mediaProfile === 'cloud' ? 'השיחה עוברת דרך LiveKit Cloud. ' : 'השיחה עוברת דרך שרת מקומי. '}
                  כדי למנוע הד, השמע בין חלונות באותו דפדפן מושתק. אפשר להפעיל אותו בהגדרות השיחה עם אוזניות.
                </p>
                </>}
                <button className="foyer-secondary" aria-describedby="quiet-hint" disabled={!s.online || s.busy} type="button" onClick={e => {
                  if (e.currentTarget.form?.reportValidity()) void beginDemo(false);
                }}>
                  הדגמה שקטה
                </button>
                <p id="quiet-hint">לשיתוף מסך בזום. רק אצלך רואים את המצלמה. אין שידור קול או וידאו בין החלונות.</p>
                <p>בשתי ההדגמות מוצג סיכום פעילויות זמני. קבלת משתתף מוחקת אותו.</p>
              </form>
              {s.error && <p role="alert">{s.error}</p>}
            </>
          ) : popup === 'help' ? (
            <>
              <p>
                צוות מורשה נכנס עם כתובת דוא״ל וסיסמה. משתתפים נכנסים דרך קישור וממתינים לאישור
                המטפלת.
              </p>
              <p>
                בדיקת המצלמה והמיקרופון מתחילה רק בלחיצה. אם הדפדפן חסם אותם, אפשר לבדוק את הרשאות האתר
                ליד שורת הכתובת.
              </p>
              <p>בהדגמה משתמשים בנתוני דמה. סדר הפעילויות מוצג למנחה מההתחלה, ללא הקלטה. קבלת משתתף חדש מוחקת את הסיכום.</p>
            </>
          ) : popup === 'guide' ? (
            <>
              <p>
                בחרי מפגש אישי או קבוצתי. הגדירי מה יוכלו המשתתפים לעשות ושלחי את הקישור בערוץ מורשה.
              </p>
              <p>
                אפשר להזמין מטפלת נוספת דרך קישור נפרד. לכל מטפלת חשבון משלה. הכניסה של כל ילד מחייבת
                אישור.
              </p>
              <p>במפגש ניתן להפעיל חימום, להזמין ילדים לבמה, להחליף תפקידים ולסיים במעגל שיתוף.</p>
            </>
          ) : popup === 'privacy' ? (
            <>
              <p>זו סביבת פיתוח לצוות בלבד. אין להזין פרטי מטופלים או להשתמש בה לטיפול אמיתי.</p>
              <p>
                המערכת אינה מקליטה את החדר. כינויים ופעילות משותפת משמשים לסנכרון המפגש. קישורים
                ואסימוני כניסה מיועדים רק למי שקיבל אותם.
              </p>
              <p>
                {s.mediaProfile === 'cloud'
                  ? 'במפגש ובהדגמה עם שמע ווידאו, השמע והתמונה עוברים דרך LiveKit Cloud.'
                  : 'השמע והתמונה מופעלים רק אחרי אישור כניסה ובחירה מפורשת במכשיר.'}{' '}
                בדיקת הציוד לפני הכניסה נשארת במכשיר הזה.
              </p>
            </>
          ) : (
            <>
              <p>
                {popup === 'logout'
                  ? 'תצאי מהחדר ומהחשבון. בהיעדר מטפלת נוספת החדר ייסגר אחרי פרק ההמתנה.'
                  : 'המפגש ייסגר לכל המשתתפים וקישור ההזמנה יפסיק לפעול.'}
              </p>
              {s.error && <p role="alert">{s.error}</p>}
              <div className="foyer-actions">
                <button onClick={() => open(null)} className="foyer-quiet">
                  חזרה
                </button>
                <button
                  className="foyer-delete"
                  disabled={s.busy}
                  onClick={() => void (popup === 'logout' ? logout() : cancel())}
                >
                  {popup === 'logout' ? 'יציאה והתנתקות' : 'כן, לבטל את המפגש'}
                </button>
              </div>
            </>
          )}
        </Popup>
      )}
    </>
  );
}
