import { useState } from 'react'
import { inviteUrl, send, type Snapshot } from './room'

// Raw links are returned once to the issuing therapist, never in room snapshots.
export function PersonalInvites({ room }: { room: Snapshot }) {
  const [issued, setIssued] = useState<{ id: string; token: string }>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = room.personalInvites ?? []
  const link = issued && pending.some(item => item.id === issued.id) ? inviteUrl(issued.token) : ''
  async function issue() {
    setBusy(true)
    setMessage('')
    try {
      const reply = await send({ op: 'issueGuestInvite' })
      const value = reply.data as { id?: unknown; token?: unknown } | undefined
      if (!reply.ok || typeof value?.id !== 'string' || typeof value?.token !== 'string') {
        setMessage(reply.error || 'לא ניתן ליצור הזמנה כרגע')
        return
      }
      setIssued({ id: value.id, token: value.token })
      setMessage('ההזמנה נוצרה. יש להעביר אותה רק למשתתף המיועד.')
    } finally {
      setBusy(false)
    }
  }
  async function revoke(id: string) {
    setBusy(true)
    try {
      const reply = await send({ op: 'revokeGuestInvite', id })
      if (reply.ok && issued?.id === id) setIssued(undefined)
      setMessage(reply.ok ? 'ההזמנה בוטלה' : reply.error || 'לא ניתן לבטל את ההזמנה')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dt-stack">
      <p>צרו קישור נפרד לכל משתתף. הוא תקף לשעה ולכניסה אחת בלבד. גם לאחר פתיחת הקישור נדרש אישור המטפלת.</p>
      <button className="primary" type="button" onClick={() => void issue()} disabled={busy}>
        יצירת קישור אישי למשתתף
      </button>
      {link && (
        <>
          <input aria-label="קישור אישי להזמנה" dir="ltr" readOnly autoComplete="off"
            value={link} onFocus={e => e.currentTarget.select()} />
          <button type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              setMessage('הקישור הועתק')
            } catch {
              setMessage('יש לסמן ולהעתיק את הקישור ידנית.')
            }
          }}>העתקת קישור אישי</button>
        </>
      )}
      {pending.length > 0 && (
        <div className="dt-stack">
          <strong>הזמנות שטרם נוצלו ({pending.length})</strong>
          {pending.map((invite, index) => (
            <div key={invite.id}>
              <small>הזמנה {index + 1} · בתוקף עד {new Date(invite.expiresAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</small>
              <button type="button" disabled={busy} onClick={() => void revoke(invite.id)}>ביטול הזמנה {index + 1}</button>
            </div>
          ))}
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}
