import type { Persona, Room } from './rooms.js'
import { factualDraft, localDraft } from './localDraft.js'
import { randomUUID } from 'node:crypto'

const speechModes = ['free', 'turn', 'actors', 'staff', 'selected'] as const
type Speech = (typeof speechModes)[number]
type Feedback = { id: string; kind: 'clap' | 'heart' | 'support' | 'group'; until: number }
type Mode = 'off' | 'asking' | 'active'
type Command = Record<string, unknown>
const deny = (): never => {
  throw Error('הפעולה אינה זמינה כרגע')
}
const guests = (r: Room) =>
  [...r.members.values()].filter((p) => !p.isHost && p.membership === 'admitted')
const activity = (r: Room) => {
  const d = r.direction.data
  return d.phase === 'warmup' ? d.warmup : d.phase
}

// Only aggregates of committed events. No names, room identifiers, drawing,
// text, media or per-child evaluation belongs in this object.
class Facts {
  private last: number
  private durations: Record<string, number> = {}
  private running = true
  private current: string
  private timeline: { event: string; at: number }[] = []
  passes = 0
  turns = 0
  swaps = 0
  outages = 0
  constructor(
    private start: number,
    r: Room,
  ) {
    this.last = start
    this.current = activity(r)
    this.mark(this.current, start)
  }
  mark(event: string, now: number) {
    if (this.timeline.length >= 60) this.timeline.shift()
    this.timeline.push({ event, at: Math.max(0, now - this.start) })
  }
  update(r: Room, now: number) {
    const running =
      !r.manualPause &&
      r.lostAt === null &&
      !r.direction.data.activityPaused &&
      !r.direction.data.warmupPaused
    const next = activity(r)
    if (running === this.running && next === this.current) return
    if (this.running)
      this.durations[this.current] = (this.durations[this.current] ?? 0) + Math.max(0, now - this.last)
    this.running = running
    this.current = next
    this.last = now
    this.mark(running ? next : 'pause', now)
  }
  snapshot(now: number) {
    const durations = { ...this.durations }
    if (this.running)
      durations[this.current] = (durations[this.current] ?? 0) + Math.max(0, now - this.last)
    return {
      durations,
      running: this.running ? this.current : '',
      since: this.start,
      timeline: this.timeline.slice(),
      passes: this.passes,
      turns: this.turns,
      swaps: this.swaps,
      outages: this.outages,
    }
  }
}

export class SessionTools {
  private speech: Speech = 'free'
  private talkingStick = false
  private previous?: { phase: string; mode: Speech; ids: string[] }
  private speakers: string[] = []
  private hideNames = false
  private feedback = {
    enabled: false,
    sound: false,
    audience: true,
    actors: true,
    blocked: [] as string[],
  }
  private effects: Feedback[] = []
  private cooldown = new Map<string, number>()
  private mode: Mode = 'off'
  private approved = new Set<string>()
  private facts?: Facts
  private pending?: AbortController
  private draft?: { body: string; source: 'local' | 'template' | 'edited'; version: number }
  private seen = new Set<string>()
  revision = 0
  configure(c: Command) {
    const speech = c.speech ?? this.speech
    if (!['free', 'turn', 'staff', 'actors'].includes(speech as string)) return deny()
    if (c.hideNames !== undefined && typeof c.hideNames !== 'boolean') return deny()
    if (c.reactions !== undefined && typeof c.reactions !== 'boolean') return deny()
    this.speech = speech as Speech
    if (typeof c.hideNames === 'boolean') this.hideNames = c.hideNames
    if (typeof c.reactions === 'boolean') this.feedback.enabled = c.reactions
  }
  check(p: Persona, c: Command, roomId: string) {
    if (c.roomId !== undefined && c.roomId !== roomId) deny()
    if (c.expectedRevision !== undefined && c.expectedRevision !== this.revision)
      throw Error('החדר התעדכן. יש לבחור שוב')
    if (c.actionId === undefined) return
    if (typeof c.actionId !== 'string' || !/^[\w-]{8,80}$/.test(c.actionId)) return deny()
    const key = p.id + ':' + c.actionId
    if (this.seen.has(key)) throw Error('הפעולה כבר התקבלה')
    if (this.seen.size >= 512) this.seen.delete(this.seen.values().next().value!)
    this.seen.add(key)
  }
  speak(r: Room, p: Persona) {
    if (p.isHost) return true
    switch (this.speech) {
      case 'free':
        return true
      case 'turn':
        return r.direction.data.turn === p.id
      case 'actors':
        return p.stage
      case 'selected':
        return this.speakers.includes(p.id)
      case 'staff':
        return false
    }
  }
  displayName(r: Room, viewer: Persona, target: Persona) {
    if (!this.hideNames || viewer.isHost || target.isHost || target === viewer) return target.name
    return 'משתתף ' + (guests(r).indexOf(target) + 1)
  }
  private mayReact(p: Persona) {
    return (
      this.feedback.enabled &&
      (p.isHost ||
        (!this.feedback.blocked.includes(p.id) &&
          (p.stage ? this.feedback.actors : this.feedback.audience)))
    )
  }
  clear() {
    this.pending?.abort()
    this.pending = undefined
    this.draft = undefined
    this.mode = 'off'
    this.facts = undefined
    this.approved.clear()
  }
  private tryStart(r: Room, now: number) {
    if (
      this.mode !== 'asking' ||
      guests(r).some((p) => !p.simulated && (!p.online || !this.approved.has(p.id)))
    )
      return
    this.mode = 'active'
    this.facts = new Facts(now, r)
  }
  generate(r: Room, p: Persona, c: Command, now: number) {
    const facts = this.facts
    if (!p.isHost || !facts || this.pending || c.version !== (this.draft?.version ?? 0)) return deny()
    return this.renderDraft(p, r, facts, c.version as number, now)
  }
  private async renderDraft(p: Persona, r: Room, facts: Facts, version: number, now: number) {
    const controller = new AbortController()
    this.pending = controller
    const { passes, turns, swaps, outages } = facts.snapshot(now)
    const counts = { passes, turns, swaps, outages }
    const body = await localDraft(counts, controller.signal)
    if (controller.signal.aborted || facts !== this.facts) return
    this.pending = undefined
    if (
      !p.online ||
      r.manualPause ||
      r.lostAt !== null ||
      r.endedAt !== null ||
      version !== (this.draft?.version ?? 0)
    )
      return
    this.draft = {
      body: body ?? factualDraft(counts),
      source: body ? 'local' : 'template',
      version: version + 1,
    }
    this.revision++
  }
  remove(p: Persona) {
    this.speakers = this.speakers.filter((id) => id !== p.id)
    if (this.previous) this.previous.ids = this.previous.ids.filter((id) => id !== p.id)
    this.feedback.blocked = this.feedback.blocked.filter((id) => id !== p.id)
    this.cooldown.delete(p.id)
    this.approved.delete(p.id)
    if (!p.simulated && p.membership === 'admitted' && this.mode === 'asking') this.clear()
  }
  departure(p: Persona, r: Room, now: number) {
    this.facts?.update(r, now)
    if (this.facts && p.membership === 'admitted') this.facts.outages++
    this.cooldown.delete(p.id)
    if (p.isHost && this.pending) {
      this.pending.abort()
      this.pending = undefined
    }
  }
  after(r: Room, c: Command, now: number, turn: string, swapped: boolean) {
    this.revision++
    const d = r.direction.data
    if (this.previous && this.previous.phase !== activity(r)) {
      this.speech = this.previous.mode
      this.speakers = this.previous.ids
      this.previous = undefined
      this.talkingStick = false
    }
    if (c.op === 'director' && c.action === 'phase' && c.value === 'sharing' && c.stick === true && d.phase === 'sharing') {
      this.previous ??= { phase: activity(r), mode: this.speech, ids: this.speakers }
      this.talkingStick = true
      this.speech = 'turn'
      this.speakers = []
    }
    if (c.op === 'approve' && this.mode !== 'off') {
      // New participants have never agreed to the existing collection.
      this.clear()
    }
    if (r.manualPause || d.activityPaused || d.warmupPaused) this.effects = []
    this.facts?.update(r, now)
    if (!this.facts) return
    if (c.op === 'director' && c.action === 'turn' && d.turn && d.turn !== turn) {
      if (d.phase === 'warmup' && ['object', 'ball'].includes(d.warmup) && turn) this.facts.passes++
      else this.facts.turns++
    }
    if (swapped || c.op === 'approveSwap') this.facts.swaps++
  }
  view(r: Room, p: Persona, now: number) {
    this.facts?.update(r, now)
    const snapshot = p.isHost ? this.facts?.snapshot(now) : undefined
    return {
      revision: this.revision,
      speech: this.speech,
      canSpeak: this.speak(r, p),
      speechScoped: !!this.previous,
      talkingStick: this.talkingStick,
      speakers: p.isHost ? [...this.speakers] : undefined,
      hideNames: this.hideNames,
      reactions: this.mayReact(p),
      sound: this.feedback.sound,
      feedback: p.isHost ? { ...this.feedback } : undefined,
      effects: this.effects
        .filter((e) => e.until > now)
        .map(({ id, kind, until }) => ({ id, kind, ms: until - now })),
      summary: this.mode,
      consented: this.approved.has(p.id),
      facts: snapshot,
      draft: p.isHost ? this.draft : undefined,
      summaryAvailable: r.seeded || process.env.STAGE_TRIAL_SUMMARY === 'yes',
    }
  }
  apply(r: Room, p: Persona, c: Command, now: number) {
    const ids = () => {
      if (
        !Array.isArray(c.ids) ||
        c.ids.length > 32 ||
        !c.ids.every((id) => typeof id === 'string' && guests(r).some((q) => q.id === id))
      )
        return deny()
      return [...new Set(c.ids as string[])]
    }
    const d = r.direction.data
    if (c.action === 'react') {
      const kind = c.kind
      if (
        !this.mayReact(p) ||
        d.activityPaused ||
        d.warmupPaused ||
        (kind !== 'heart' && kind !== 'support' && kind !== 'clap' && !(p.isHost && kind === 'group'))
      )
        return deny()
      if ((this.cooldown.get(p.id) ?? 0) > now) throw Error('אפשר להגיב שוב בעוד רגע')
      this.cooldown.set(p.id, now + 2200)
      this.effects = [
        ...this.effects.filter((e) => e.until > now).slice(-3),
        { id: randomUUID(), kind, until: now + 2000 },
      ]
      return
    }
    if (c.action === 'stopSummary') {
      this.clear()
      return
    }
    if (c.action === 'consent' && !p.isHost && this.mode === 'asking' && c.value === true) {
      this.approved.add(p.id)
      this.tryStart(r, now)
      return
    }
    if (!p.isHost) return deny()
    switch (c.action) {
      case 'summary':
        if (
          (!r.seeded && process.env.STAGE_TRIAL_SUMMARY !== 'yes') ||
          c.synthetic !== true ||
          this.mode !== 'off'
        )
          return deny()
        this.mode = 'asking'
        this.tryStart(r, now)
        break
      case 'editDraft':
        if (
          !this.facts ||
          !this.draft ||
          c.version !== this.draft.version ||
          typeof c.body !== 'string' ||
          !c.body.trim() ||
          c.body.length > 1200
        )
          throw Error('הטיוטה השתנתה או אינה תקינה. יש לפתוח אותה מחדש')
        this.draft = { body: c.body.trim(), version: this.draft.version + 1, source: 'edited' }
        break
      case 'mark':
        if (!this.facts) return deny()
        this.facts.mark('mark', now)
        break
      case 'names':
        if (typeof c.hidden !== 'boolean') return deny()
        this.hideNames = c.hidden
        break
      case 'feedback':
        if (c.key === 'blocked') this.feedback.blocked = ids()
        else if (
          (c.key === 'enabled' || c.key === 'audience' || c.key === 'actors' || c.key === 'sound') &&
          typeof c.value === 'boolean'
        )
          this.feedback[c.key] = c.value
        else return deny()
        this.effects = []
        break
      case 'releaseStick': {
        if (!this.talkingStick || this.previous?.phase !== 'sharing') return deny()
        this.talkingStick = false
        this.speech = this.previous.mode
        this.speakers = this.previous.ids
        this.previous = undefined
        return
      }
      case 'speech': {
        if (!speechModes.includes(c.mode as Speech)) return deny()
        const selected = c.mode === 'selected' ? ids() : []
        if (c.activityOnly === true && d.phase !== 'open')
          this.previous ??= { phase: activity(r), mode: this.speech, ids: this.speakers }
        else this.previous = undefined
        this.talkingStick = false
        this.speech = c.mode as Speech
        this.speakers = selected
        break
      }
      default:
        deny()
    }
  }
}
