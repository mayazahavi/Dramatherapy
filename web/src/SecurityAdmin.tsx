import { useEffect, useRef, useState, type FormEvent } from 'react';
import { send } from './room';
import { DramaLogo, type Session } from './FoyerParts';
import './security-admin.css';

type Account = {
  username: string; enabled: boolean; status: 'disabled' | 'registered' | 'pending' | 'expired' | 'unregistered';
  expiresAt: string | null; needsPassword: boolean;
};
type Action = 'create' | 'enroll' | 'replace' | 'recover' | 'disable' | 'enable';
type Issued = { username: string; enrollmentCode: string; expiresAt: string; choosePassword: boolean };
const statusNames = { disabled: 'חסום', registered: 'רשום', pending: 'ממתין לרישום', expired: 'קוד פג תוקף', unregistered: 'לא רשום' };
const names: Record<Action,string> = {
  create: 'יצירת חשבון', enroll: 'הנפקת קוד רישום', replace: 'החלפת Passkey',
  recover: 'איפוס סיסמה ו-Passkey', disable: 'חסימת חשבון', enable: 'הפעלה מחדש',
};
const when = (date: string) => new Date(date).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });

export function SecurityAdminWorkspace({ s }: { s: Session }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{ action: Action; username: string }>();
  const [issued, setIssued] = useState<Issued>();
  const [busy, setBusy] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const mounted = useRef(true);
  async function refresh() {
    const result = await send({ op: 'securityAdmin', action: 'list' });
    if (!mounted.current) return;
    if (!result.ok) { setError(result.error || 'לא ניתן לטעון חשבונות'); return; }
    const data = result.data as { accounts: Account[]; truncated: boolean };
    setAccounts(data.accounts);
    setTruncated(data.truncated);
  }
  useEffect(() => {
    mounted.current = true;
    setBusy(true);
    void refresh().finally(() => { if (mounted.current) setBusy(false); });
    return () => { mounted.current = false; };
  }, []);
  async function run(action: Action, target: string) {
    if (busy) return;
    setBusy(true); setError(''); setNotice(''); setPending(undefined); setIssued(undefined);
    try {
      const result = await send({ op: 'securityAdmin', action, username: target, confirm: true });
      if (!mounted.current) return;
      if (!result.ok) { setError(result.error || 'הפעולה לא התבצעה'); return; }
      const data = result.data as Partial<Issued>;
      if (data.enrollmentCode && data.expiresAt && data.username)
        setIssued({ username: data.username, enrollmentCode: data.enrollmentCode,
          expiresAt: data.expiresAt, choosePassword: data.choosePassword === true });
      else setNotice('החשבון נחסם והגישה בוטלה.');
      if (action === 'create') setUsername('');
      await refresh();
    } finally { if (mounted.current) setBusy(false); }
  }
  function create(event: FormEvent) {
    event.preventDefault();
    void run('create', username.trim());
  }
  function request(action: Action, target: string) {
    setError(''); setNotice('');
    if (action === 'enroll') void run(action,target);
    else setPending({ action, username: target });
  }
  async function copy() {
    if (!issued) return;
    try { await navigator.clipboard.writeText(issued.enrollmentCode); setNotice('קוד הרישום הועתק.'); }
    catch { setError('לא ניתן להעתיק. אפשר לבחור ולהעתיק את הקוד ידנית.'); }
  }
  return (
    <main className="security-admin" dir="rtl">
      <header className="security-admin-header">
        <div className="security-admin-brand"><DramaLogo /><div><h1>ניהול גישה לצוות</h1><p dir="ltr">{s.email}</p></div></div>
        <button type="button" onClick={() => { setIssued(undefined); void s.command({op:'signOut'}); }}>התנתקות</button>
      </header>
      <div className="security-admin-content">
        <form className="security-admin-panel" onSubmit={create}>
          <h2>חשבון מטפלת חדש</h2>
          <p>המטפלת תקבל קוד אישי התקף ל-30 דקות ותבחר בעצמה סיסמה ו-Passkey.</p>
          <label htmlFor="security-new-email">כתובת מייל</label>
          <div className="security-admin-actions">
            <input id="security-new-email" type="email" dir="ltr" autoComplete="off" required maxLength={48}
              value={username} onChange={event=>setUsername(event.target.value)} disabled={busy} placeholder="staff@example.test" />
            <button className="security-admin-primary" disabled={busy || !s.online}>יצירת חשבון והנפקת קוד</button>
          </div>
        </form>
        {issued && <section className="security-admin-panel security-admin-issued" aria-label="קוד רישום אישי">
          <h2>קוד רישום עבור {issued.username}</h2>
          <p>תקף עד {when(issued.expiresAt)}. מוצג כרגע בלבד; יש למסור לנמען שזוהה בערוץ מאושר, בנפרד ממפתח הצוות.</p>
          <p>{issued.choosePassword ? 'המטפלת תבחר סיסמה חדשה בעת הרישום.' : 'המטפלת תזין את הסיסמה הקיימת בעת הרישום.'}</p>
          <input aria-label="קוד רישום אישי" dir="ltr" readOnly value={issued.enrollmentCode} autoComplete="off" />
          <div className="security-admin-actions"><button type="button" onClick={()=>void copy()}>העתקת הקוד</button><button type="button" onClick={()=>{ setIssued(undefined); setNotice(''); }}>סגירה והסתרה</button></div>
        </section>}
        {pending && <section className="security-admin-panel security-admin-confirm" role="alert">
          <h2>אישור {names[pending.action]}</h2>
          <p>{pending.username} — הפעולה מבטלת את הגישה הקודמת ועשויה לנתק מפגש פעיל. יש לבצע שינוי מחוץ למפגש מתוכנן.</p>
          <div className="security-admin-actions"><button type="button" className="security-admin-danger"
            disabled={busy} onClick={()=>void run(pending.action,pending.username)}>אישור הפעולה</button>
            <button type="button" onClick={()=>setPending(undefined)}>ביטול</button></div>
        </section>}
        {error && <p role="alert" className="security-admin-error">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <section className="security-admin-panel">
          <div className="security-admin-list-heading"><h2>חשבונות מטפלות</h2><button type="button" disabled={busy}
            onClick={()=>{setBusy(true); setError(''); void refresh().finally(()=>setBusy(false));}}>רענון</button></div>
          {busy && <p role="status">טוען…</p>}
          {!busy && !accounts.length && <p>אין חשבונות מטפלות להצגה.</p>}
          {truncated && <p>מוצגים עד 200 חשבונות.</p>}
          <ul className="security-admin-list">{accounts.map(account=><li key={account.username}>
            <div><strong dir="ltr">{account.username}</strong><small className={'security-admin-status '+account.status}>{statusNames[account.status]}</small>
              {account.status==='pending' && account.expiresAt && <small>תוקף קוד: {when(account.expiresAt)}</small>}</div>
            <div className="security-admin-actions">
              {account.enabled ? <>
                {account.status==='unregistered' ? <button type="button" disabled={busy} onClick={()=>request('enroll',account.username)}>הנפקת קוד</button>
                  : <button type="button" disabled={busy} onClick={()=>request('replace',account.username)}>החלפת Passkey</button>}
                <button type="button" disabled={busy} onClick={()=>request('recover',account.username)}>איפוס מלא</button>
                <button type="button" disabled={busy} className="security-admin-danger" onClick={()=>request('disable',account.username)}>חסימה</button>
              </> : <button type="button" disabled={busy} onClick={()=>request('enable',account.username)}>הפעלה מחדש</button>}
            </div>
          </li>)}</ul>
        </section>
      </div>
    </main>
  );
}
