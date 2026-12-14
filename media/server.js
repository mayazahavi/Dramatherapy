import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
  ParticipantInfo_State,
} from 'livekit-server-sdk'

// Never expose the API key/secret pair or application invite to the browser.
// Missing rooms and participants are already in the desired state after cleanup.
async function ensureGone(action) {
  for (let attempt = 0; ; attempt++) {
    try {
      await action()
      return
    } catch (error) {
      if (error?.code === 'not_found' || error?.status === 404) return
      if (attempt === 2) throw new Error('Cannot verify media shutdown')
      await wait(150 * (attempt + 1))
    }
  }
}

export class StageMedia {
  #key
  #secret
  #url
  #service
  #active = new Map()
  #closing = new Map()
  #opening = new Map()

  constructor(env = process.env, service) {
    const { LIVEKIT_URL: address, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = env
    if (!address && !key && !secret) return
    if (!address || !key || !secret) throw new Error('Incomplete LiveKit configuration')
    const url = new URL(address)
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if (
      !(url.protocol === 'wss:' || (local && url.protocol === 'ws:')) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      url.pathname !== '/'
    ) {
      throw new Error('LiveKit requires a wss endpoint or loopback development ws endpoint')
    }
    this.#key = key
    this.#secret = secret
    this.#url = url.origin
    url.protocol = url.protocol === 'ws:' ? 'http:' : 'https:'
    this.#service = service ?? new RoomServiceClient(url.origin, key, secret, { requestTimeout: 3 })
  }

  get enabled() {
    return !!this.#service
  }

  isCurrent(roomId, generation) {
    return !!generation && this.#active.get(roomId) === generation
  }

  activate(roomId) {
    if (!this.enabled) return
    if (this.#closing.has(roomId)) throw new Error('Previous media room still closing')
    if (!this.#active.has(roomId)) this.#active.set(roomId, randomUUID())
  }

  async ticket(roomId, identity, authorized) {
    const generation = this.#active.get(roomId)
    if (!generation || !authorized()) return null
    // The local SFU has room.auto_create=false. An old bearer token therefore
    // cannot silently recreate the deleted generation after suspension.
    if (!this.#opening.has(generation)) {
      const creating = this.#service.createRoom({
        name: generation,
        emptyTimeout: 60,
        departureTimeout: 1,
        maxParticipants: 32,
      })
      this.#opening.set(generation, creating)
    }
    await this.#opening.get(generation)
    if (!this.isCurrent(roomId, generation) || !authorized()) return null
    const access = new AccessToken(this.#key, this.#secret, { identity, ttl: 45 })
    access.addGrant({
      room: generation,
      roomJoin: true,
      canPublish: false,
      canSubscribe: false,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    })
    const token = await access.toJwt()
    if (this.#active.get(roomId) !== generation || !authorized()) return null
    return { url: this.#url, token, generation }
  }

  async confirm(roomId, identity, generation, authorized, microphone = true) {
    const allowed = () => !!generation && this.#active.get(roomId) === generation && authorized()
    if (!allowed()) return false
    try {
      await this.#service.updateParticipant(generation, identity, {
        permission: {
          canPublish: true,
          canSubscribe: true,
          canPublishData: false,
          canUpdateMetadata: false,
          canPublishSources: microphone
            ? [TrackSource.CAMERA, TrackSource.MICROPHONE]
            : [TrackSource.CAMERA],
        },
      })
      if (allowed()) return true
    } catch {
      // A timed-out update might have taken effect. Remove the participant in either case.
    }
    await ensureGone(() => this.#service.removeParticipant(generation, identity))
    return false
  }

  async present(roomId, identity) {
    const generation = this.#active.get(roomId)
    if (!generation) return false
    try {
      const participant = await this.#service.getParticipant(generation, identity)
      return (
        this.isCurrent(roomId, generation) &&
        participant.identity === identity &&
        participant.state === ParticipantInfo_State.ACTIVE
      )
    } catch {
      return false
    }
  }

  async remove(roomId, identity) {
    const generation = this.#active.get(roomId)
    if (generation) await ensureGone(() => this.#service.removeParticipant(generation, identity))
  }

  async suspend(roomId) {
    const generation = this.#active.get(roomId) ?? this.#closing.get(roomId)
    if (!generation) return
    this.#active.delete(roomId)
    this.#closing.set(roomId, generation)
    // If createRoom raced with a pause, delete only after the request settles.
    const opening = this.#opening.get(generation)
    if (opening) await opening.catch(() => {})
    this.#opening.delete(generation)
    await ensureGone(() => this.#service.deleteRoom(generation))
    if (this.#closing.get(roomId) === generation) this.#closing.delete(roomId)
  }
}
