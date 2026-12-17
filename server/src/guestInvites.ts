import { createHash, randomUUID } from 'node:crypto'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
type Entry = { id: string; room: string; expiresAt: number }

// Invitation credentials are separate from room IDs, accepted only once,
// and kept in memory as hashes. A consumed link cannot resume a session.
export class GuestInvites {
  private readonly entries = new Map<string, Entry>()
  constructor(private readonly now = Date.now) {}
  sweep() {
    for (const [key, value] of this.entries)
      if (value.expiresAt <= this.now()) this.entries.delete(key)
  }
  issue(room: string) {
    this.sweep()
    if (this.list(room).length >= 32) throw Error('יש יותר מדי הזמנות פעילות')
    const token = randomUUID()
    const entry = { id: randomUUID(), room, expiresAt: this.now() + 60 * 60_000 }
    this.entries.set(hash(token), entry)
    return { id: entry.id, token, expiresAt: entry.expiresAt }
  }
  resolve(token: unknown) {
    if (typeof token !== 'string' || !uuid.test(token)) return undefined
    const entry = this.entries.get(hash(token))
    return entry && entry.expiresAt > this.now() ? entry.room : undefined
  }
  consume(token: unknown) {
    if (typeof token === 'string' && uuid.test(token)) this.entries.delete(hash(token))
  }
  list(room: string) {
    this.sweep()
    return [...this.entries.values()].filter(entry => entry.room === room)
      .map(({ id, expiresAt }) => ({ id, expiresAt }))
  }
  revoke(room: string, id: unknown) {
    for (const [key, value] of this.entries)
      if (value.room === room && value.id === id) {
        this.entries.delete(key)
        return true
      }
    return false
  }
  end(room: string) {
    for (const [key, value] of this.entries) if (value.room === room) this.entries.delete(key)
  }
}
