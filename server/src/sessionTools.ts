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

// Keep only event labels, relative times and summary-local aliases. Never keep
// names, participant IDs, media, free text or clinical inferences in the report.
type Interval = {
  event: string
  at: number
  ms: number
  present: Set<string>
  involved: Set<string>
}

class Facts {
  private durations: Record<string, number> = {}
  private intervals: Interval[] = []
  private marks: number[] = []
  private aliases = new WeakMap<Persona, string>()
  private roster = new Set<string>()
  private hosts = 0
  private guests = 0
  private omitted = 0
  private lastSample = 0
  private speechMs = new Map<string, number>()
  passes = 0
  turns = 0
  swaps = 0
  outages = 0
  constructor(
    private start: number,
    r: Room,
    readonly demoEventsOnly = false,
  ) {
    this.update(r, start)
  }
  mark(now: number) {
    if (this.marks.length >= 60) this.marks.shift()
    this.marks.push(Math.max(0, now - this.start))
  }
  private alias(p: Persona) {
    let alias = this.aliases.get(p)
    if (!alias) {
      alias = p.isHost ? 'מנחה ' + ++this.hosts : 'משתתף ' + ++this.guests
      this.aliases.set(p, alias)
    }
    return alias
  }
  existingAlias(p: Persona) {
    return this.aliases.get(p)
  }
  update(r: Room, now: number) {
    const d = r.direction.data
    const paused = r.manualPause || r.lostAt !== null || d.activityPaused || d.warmupPaused
    const event = paused ? 'pause' : activity(r)
    const at = Math.max(0, now - this.start)
    let current = this.intervals.at(-1)
    if (current?.event !== event) {
      if (current) {
        current.ms = Math.max(0, at - current.at)
        if (current.event !== 'pause')
          this.durations[current.event] = (this.durations[current.event] ?? 0) + current.ms
      }
      current = { event, at, ms: 0, present: new Set(), involved: new Set() }
      this.intervals.push(current)
      if (this.intervals.length > 60) {
        this.intervals.shift()
        this.omitted++
        this.marks = this.marks.filter((ms) => ms >= this.intervals[0].at)
      }
    }
    if (paused) return
    for (const p of r.members.values()) {
      if (!p.online || p.membership !== 'admitted') continue
      const alias = this.alias(p)
      this.roster.add(alias)
      current.present.add(alias)
      // A turn or a stage appearance is observable. Neither proves speech.
      if (p.stage || p.id === d.turn || p.id === d.improvPartner || p.id === d.centerId)
        current.involved.add(alias)
    }
  }
  voiceSample(r: Room, c: Command, now: number) {
    if (this.demoEventsOnly || c.since !== this.start || !Array.isArray(c.ids) || !c.ids.length || c.ids.length > 32)
      return deny()
    const speakers = new Set<Persona>()
    for (const id of c.ids) {
      const target = typeof id === 'string' ? r.members.get(id) : undefined
      if (!target || !target.online || target.simulated || target.membership !== 'admitted')
        return deny()
      speakers.add(target)
    }
    this.update(r, now)
    const segment = this.intervals.at(-1)!
    if (segment.event === 'pause') return
    // One observation per second from the primary facilitator. Never credit
    // pauses, missed samples, the same interval twice, or a client-supplied time.
    const ms = Math.min(1000, now - Math.max(this.lastSample, this.start + segment.at))
    if (ms <= 0) return
    this.lastSample = now
    for (const speaker of speakers) {
      const alias = this.alias(speaker)
      this.speechMs.set(alias, (this.speechMs.get(alias) ?? 0) + ms)
    }
  }
  counts() {
    return { passes: this.passes, turns: this.turns, swaps: this.swaps, outages: this.outages }
  }
  snapshot(now: number) {
    const durations = { ...this.durations }
    const current = this.intervals.at(-1)!
    const running = current.event === 'pause' ? '' : current.event
    const elapsed = Math.max(0, now - this.start - current.at)
    if (running) durations[running] = (durations[running] ?? 0) + elapsed
    return {
      durations,
      running,
      since: this.start,
      observedAt: now,
      roster: [...this.roster],
      demoEventsOnly: this.demoEventsOnly,
      speechMs: Object.fromEntries(this.speechMs),
      omitted: this.omitted,
      marks: [...this.marks],
      timeline: this.intervals.map((item) => ({
        event: item.event,
        at: item.at,
        ms: item === current ? elapsed : item.ms,
        present: [...item.present],
        involved: [...item.involved],
      })),
      ...this.counts(),
    }
  }
}

export class SessionTools {
  private speech: Speech = 'free'
  private legacyStick = false
  private stickSpeech = false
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
  private autoRequest = false
  private facts?: Facts
  private pending?: AbortController
  private live?: { key: string; body: string }
  private liveJob?: { key: string; controller: AbortController; result: Promise<string | null> }
  private liveKey = ''
  private liveAfter = 0
  private nextInference = 0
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
  private hasStick(r: Room) {
    return this.legacyStick || r.direction.data.warmup === 'stick'
  }
  private currentSpeech(r: Room): Speech {
    // A prop may sit on top of a temporary round policy. Keep both prior rules
    // intact until a speaker is chosen and restore them on return or departure.
    return this.stickSpeech && this.hasStick(r) && r.direction.data.turn ? 'turn' : this.speech
  }
  speak(r: Room, p: Persona) {
    if (p.isHost) return true
    switch (this.currentSpeech(r)) {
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
  // Bind only current room members to existing aliases on the facilitator's
  // live roster. No identifiers or names enter Facts snapshots or model input.
  summaryAlias(viewer: Persona, target: Persona) {
    return viewer.isHost ? this.facts?.existingAlias(target) : undefined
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
    this.autoRequest = false
    this.liveJob?.controller.abort()
    this.liveJob = undefined
    this.live = undefined
    this.liveKey = ''
    this.liveAfter = this.nextInference = 0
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
  startDemo(r: Room, now: number) {
    if (!r.seeded || this.mode !== 'off' || [...r.members.values()].some(p => p.id !== r.host && !p.simulated))
      return deny()
    this.mode = 'active'
    // A demo can describe the sequence of activities before guests arrive.
    // Never sample the facilitator's microphone automatically, even in video demos.
    this.facts = new Facts(now, r, true)
  }
  // The live model receives only four counters. Time, presence and speech
  // estimates are shown beside the text and never become part of a prompt.
  refreshLive(now: number) {
    const facts = this.facts
    if (!facts || process.env.STAGE_TRIAL_LLAMA !== 'yes' || this.pending || this.liveJob) return
    const counts = facts.counts()
    const key = JSON.stringify(counts)
    if (this.live?.key === key) return
    if (this.liveKey !== key) {
      this.liveKey = key
      this.liveAfter = now + 1000
      return
    }
    if (now < this.liveAfter || now < this.nextInference) return
    this.nextInference = now + 10000
    const controller = new AbortController()
    const result = localDraft(counts, controller.signal)
    this.liveJob = { key, controller, result }
    return result.then((body) => {
      if (controller.signal.aborted || this.facts !== facts) return false
      this.liveJob = undefined
      if (!body || JSON.stringify(facts.counts()) !== key) return false
      this.live = { key, body }
      return true
    })
  }
  generate(r: Room, p: Persona, c: Command) {
    const facts = this.facts
    if (!p.isHost || !facts || this.pending || c.version !== (this.draft?.version ?? 0)) return deny()
    return this.renderDraft(p, r, facts, c.version as number)
  }
  private async renderDraft(p: Persona, r: Room, facts: Facts, version: number) {
    const controller = new AbortController()
    this.pending = controller
    const counts = facts.counts()
    const key = JSON.stringify(counts)
    // Reuse a matching live result. A stale job must first release the
    // single local model, otherwise an explicit draft could silently fall back.
    const job = this.liveJob
    if (job && job.key !== key) {
      this.liveJob = undefined
      job.controller.abort()
      await job.result
    }
    const body = this.live?.key === key ? this.live.body
      : job?.key === key ? await job.result
      : await localDraft(counts, controller.signal)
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
    }
    if (d.phase !== 'sharing' || d.warmup !== 'choose') this.legacyStick = false
    if (c.op === 'director' && c.action === 'phase' && c.value === 'sharing' && c.stick === true && d.warmup === 'choose')
      this.legacyStick = true
    if (!this.hasStick(r)) this.stickSpeech = false
    else if (c.op === 'director' && (
      (c.action === 'phase' && c.stick === true) ||
      ((c.action === 'circleItem' || c.action === 'warmup') && c.value === 'stick')
    )) this.stickSpeech = true
    // Only a facilitator's explicit start command in an enabled trial can arm
    // the request. Never treat starting or joining the room as guest consent.
    if (c.op === 'start' && !r.seeded && c.requestSummary === true && process.env.STAGE_TRIAL_SUMMARY === 'yes') {
      this.autoRequest = true
      this.mode = 'asking'
    }
    if (c.op === 'approve' && this.mode !== 'off') {
      // In a trial, discard prior data and ask the entire new group again.
      // Once anyone declines, clear() disarms this for all future admissions.
      const askAgain = this.autoRequest
      this.clear()
      if (askAgain) {
        this.autoRequest = true
        this.mode = 'asking'
      }
    }
    if (r.manualPause || d.activityPaused || d.warmupPaused) this.effects = []
    this.facts?.update(r, now)
    if (!this.facts) return
    if (c.op === 'director' && (c.action === 'turn' || c.action === 'decideSpeaker') && d.turn && d.turn !== turn) {
      if (['object', 'ball'].includes(d.warmup) && turn) this.facts.passes++
      else this.facts.turns++
    }
    if (swapped || c.op === 'approveSwap') this.facts.swaps++
  }
  view(r: Room, p: Persona, now: number) {
    this.facts?.update(r, now)
    const snapshot = p.isHost ? this.facts?.snapshot(now) : undefined
    const counts = p.isHost ? this.facts?.counts() : undefined
    const live = counts && this.live?.key === JSON.stringify(counts) ? this.live.body : undefined
    return {
      revision: this.revision,
      speech: this.currentSpeech(r),
      canSpeak: this.speak(r, p),
      speechScoped: !!this.previous || this.stickSpeech,
      talkingStick: this.hasStick(r),
      speakers: p.isHost ? (this.currentSpeech(r) === 'selected' ? [...this.speakers] : []) : undefined,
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
      liveSummary: counts ? { body: live ?? factualDraft(counts), local: !!live } : undefined,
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
      case 'voiceSample':
        if (r.host !== p.id || !this.facts) return deny()
        this.facts.voiceSample(r, c, now)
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
        this.facts.mark(now)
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
        if (!this.legacyStick) return deny()
        this.legacyStick = false
        return
      }
      case 'speech': {
        if (!speechModes.includes(c.mode as Speech)) return deny()
        const selected = c.mode === 'selected' ? ids() : []
        if (c.activityOnly === true && d.phase !== 'open')
          this.previous ??= { phase: activity(r), mode: this.speech, ids: this.speakers }
        else this.previous = undefined
        this.legacyStick = false
        this.stickSpeech = false
        this.speech = c.mode as Speech
        this.speakers = selected
        break
      }
      default:
        deny()
    }
  }
}
