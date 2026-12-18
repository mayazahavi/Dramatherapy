import React, { useEffect, useRef, useState, useReducer } from 'react'
import {
  AudioPresets,
  ExternalE2EEKeyProvider,
  isE2EESupported,
  Room,
  RoomEvent,
  Track,
  RemoteAudioTrack,
  type LocalVideoTrack,
  type RemoteVideoTrack,
} from 'livekit-client'
import type { MediaTicket } from './server.js'

export type { MediaTicket }
type Status = 'off' | 'connecting' | 'connected' | 'failed'
type Notify = (generation: string) => void
type Devices = { cameraId?: string; microphoneId?: string; speakerId?: string }

// Any meeting can have a participant invitation open in another browser tab.
// Both microphones may then come from the same computer. Discover
// these copies by transient LiveKit SIDs only, never by device, ticket or name.
function useRoomPlayback(room: Room | null) {
  const [siblings, setSiblings] = useState<ReadonlySet<string>>(new Set())
  const [listen, setListen] = useState(false)
  useEffect(() => {
    setSiblings(new Set())
    setListen(false)
    if (!room || typeof BroadcastChannel === 'undefined') return
    let channel: BroadcastChannel
    try {
      channel = new BroadcastChannel('stage-playback-' + room.name)
    } catch {
      // Private contexts can block cross-tab messaging. Keep normal playback.
      return
    }
    const sid = room.localParticipant.sid
    const remove = (peer: { sid: string }) => {
      setSiblings(previous => {
        if (!previous.has(peer.sid)) return previous
        const next = new Set(previous)
        next.delete(peer.sid)
        return next
      })
    }
    channel.onmessage = ({ data }) => {
      if (typeof data?.sid !== 'string' || data.sid === sid) return
      if (data.type === 'leave') return remove(data)
      if (data.type !== 'join' && data.type !== 'present') return
      setSiblings(previous => previous.has(data.sid) ? previous : new Set(previous).add(data.sid))
      if (data.type === 'join') channel.postMessage({ type: 'present', sid })
    }
    room.on(RoomEvent.ParticipantDisconnected, remove)
    channel.postMessage({ type: 'join', sid })
    return () => {
      room.off(RoomEvent.ParticipantDisconnected, remove)
      channel.postMessage({ type: 'leave', sid })
      channel.close()
    }
  }, [room])
  return { siblings, listen, setListen }
}

// Device capture is separate from connecting. Never persist a ticket.
export function useStageMedia(
  ticket: (MediaTicket & { secret: ArrayBuffer }) | null | undefined,
  active: boolean,
  onConnected: Notify,
  onLost?: Notify,
  devices?: Devices,
) {
  const [room, setRoom] = useState<Room | null>(null)
  const [status, setStatus] = useState<Status>('off')
  const [error, setError] = useState<string | null>(null)
  const [audioBlocked, setBlocked] = useState(false)
  type Opening = { owner: Room; cancelled: boolean; track?: { stop: () => void } }
  const pending = useRef(new Map<string, Opening>())
  const connectedRoom = useRef<Room | null>(null)
  const [, refresh] = useReducer((n) => n + 1, 0)
  const handlers = useRef({ onConnected, onLost })
  const selected = useRef<Devices>({ ...devices })
  useEffect(() => {
    selected.current = { ...devices }
  }, [devices?.cameraId, devices?.microphoneId, devices?.speakerId])
  handlers.current = { onConnected, onLost }
  const { generation, url, token, secret } = ticket ?? {}

  useEffect(() => {
    setRoom(null)
    setBlocked(false)
    if (!active || !token || !url || !generation) {
      setStatus('off')
      return
    }
    setError(null)
    setStatus('connecting')
    const unavailable = () => {
      setStatus('failed')
      setError('לא ניתן להצפין את השיחה. נסו דפדפן מעודכן.')
      handlers.current.onLost?.(generation)
    }
    if (!isE2EESupported() || secret?.byteLength !== 32 || !window.isSecureContext) {
      unavailable()
      return
    }
    let worker: Worker
    try {
      worker = new Worker(new URL('./cryptor.ts', import.meta.url), { type: 'module' })
    } catch {
      unavailable()
      return
    }
    const keyProvider = new ExternalE2EEKeyProvider()
    const instance = new Room({
      encryption: { keyProvider, worker },
      dynacast: true,
      adaptiveStream: true,
      audioCaptureDefaults: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        voiceIsolation: { ideal: true },
      },
      // Keep quiet syllables. LiveKit disables redundant encoding for encrypted tracks.
      publishDefaults: { audioPreset: AudioPresets.music, dtx: false, red: true },
      ...(selected.current.speakerId
        ? { audioOutput: { deviceId: selected.current.speakerId } }
        : {}),
    })
    let closed = false
    const fail = () => {
      if (closed) return
      closed = true
      clearTimeout(deadline)
      setStatus('failed')
      setError('חיבור השיחה אבד. אפשר לנסות לרענן את הדף.')
      connectedRoom.current = null
      setRoom(null)
      void instance.dispose().catch(() => worker.terminate())
      handlers.current.onLost?.(generation)
    }
    const deadline = setTimeout(fail, 15000)
    const permissions = () => {
      if (closed) return
      const grants = instance.localParticipant.permissions
      if (grants?.canPublish && grants.canSubscribe && instance.isE2EEEnabled) {
        clearTimeout(deadline)
        connectedRoom.current = instance
        setRoom(instance)
        setStatus('connected')
        setBlocked(!instance.canPlaybackAudio)
      }
    }
    instance
      .on(RoomEvent.EncryptionError, fail)
      .on(RoomEvent.ParticipantEncryptionStatusChanged, (enabled, who) => {
        if (!enabled && (!who || who === instance.localParticipant ||
          [...who.trackPublications.values()].some(pub => !pub.isEncrypted))) fail()
      })
      .on(RoomEvent.TrackPublished, publication => {
        if (!publication.isEncrypted) fail()
      })
      .on(RoomEvent.TrackSubscribed, (_track, publication) => {
        if (!publication.isEncrypted) fail()
      })
      .on(RoomEvent.ParticipantPermissionsChanged, permissions)
      .on(RoomEvent.Disconnected, fail)
      .on(RoomEvent.Reconnecting, fail)
      .on(RoomEvent.AudioPlaybackStatusChanged, (playing) => {
        if (!closed) setBlocked(!playing)
      })
      .on(RoomEvent.ConnectionQualityChanged, refresh)
      .on(RoomEvent.LocalTrackPublished, refresh)
      .on(RoomEvent.LocalTrackUnpublished, refresh)
      .on(RoomEvent.TrackMuted, refresh)
      .on(RoomEvent.TrackUnmuted, refresh)
    // A deferred start lets StrictMode discard the first effect before opening a second socket.
    void Promise.resolve()
      .then(async () => {
        if (closed) return
        await keyProvider.setKey(secret)
        if (closed) return
        // Wait for worker acknowledgement before connecting or requesting any grants.
        const ready = new Promise<void>(resolve => {
          instance.on(RoomEvent.ParticipantEncryptionStatusChanged, (enabled, who) => {
            if (enabled && who === instance.localParticipant) resolve()
          })
        })
        await instance.setE2EEEnabled(true)
        await ready
        if (closed) return
        await instance.connect(url, token)
        if (closed) {
          await instance.disconnect()
          return
        }
        if (!instance.isE2EEEnabled || !instance.localParticipant.isE2EEEnabled) return fail()
        handlers.current.onConnected(generation)
        permissions()
      })
      .catch(fail)
    return () => {
      closed = true
      connectedRoom.current = null
      clearTimeout(deadline)
      for (const [source, entry] of pending.current) {
        if (entry.owner !== instance) continue
        entry.cancelled = true
        entry.track?.stop()
        pending.current.delete(source)
      }
      instance.removeAllListeners()
      void instance.dispose().catch(() => worker.terminate())
    }
  }, [active, url, token, generation, secret])

  const current = active && ticket && status === 'connected' ? room : null
  const playback = useRoomPlayback(current)
  const opening = (source: Track.Source) => {
    const entry = pending.current.get(source)
    return !!current && entry?.owner === current && !entry.cancelled
  }
  async function setPublishing(camera: boolean, enable?: boolean) {
    if (!current || connectedRoom.current !== current) return
    const local = current.localParticipant
    const source = camera ? Track.Source.Camera : Track.Source.Microphone
    const published = local.getTrackPublication(source)?.track
    const previous = pending.current.get(source)
    const on = enable ?? !(published || previous)
    if (!on && previous) {
      previous.cancelled = true
      previous.track?.stop()
      refresh()
      return
    }
    if (previous || on === Boolean(published)) return
    const entry: Opening = { owner: current, cancelled: false }
    if (on) pending.current.set(source, entry)
    setError(null)
    refresh()
    try {
      if (!on && published) {
        published.stop()
        await local.unpublishTrack(published, true)
      } else {
        // Ask for the device first. This avoids reserving an audio publication
        // on the SFU while the user is still deciding about browser permission.
        const preferred = camera ? selected.current.cameraId : selected.current.microphoneId
        const options = preferred ? { deviceId: { exact: preferred } } : true
        const [track] = await local.createTracks(camera ? { video: options } : { audio: options })
        if (!track) throw new Error('No device track')
        entry.track = track
        if (entry.cancelled || connectedRoom.current !== current) {
          track.stop()
          return
        }
        try {
          if (!current.isE2EEEnabled || !local.isE2EEEnabled) throw Error('Media encryption required')
          const publication = await local.publishTrack(track, { source })
          if (!publication.isEncrypted) {
            await local.unpublishTrack(track, true)
            throw Error('Media encryption required')
          }
        } catch (error) {
          track.stop()
          throw error
        }
        if (entry.cancelled || connectedRoom.current !== current) {
          track.stop()
          await local.unpublishTrack(track, true)
          return
        }
      }
      refresh()
    } catch {
      if (!entry.cancelled && connectedRoom.current === current) {
        setError(
          camera
            ? 'אין גישה למצלמה. בדקו את הרשאות הדפדפן.'
            : 'אין גישה למיקרופון. בדקו את הרשאות הדפדפן.',
        )
      }
    } finally {
      if (pending.current.get(source) === entry) {
        pending.current.delete(source)
        refresh()
      }
    }
  }
  async function startAudio() {
    if (!current) return
    try {
      await current.startAudio()
      setBlocked(!current.canPlaybackAudio)
    } catch {
      setBlocked(true)
    }
  }
  async function switchDevice(kind: MediaDeviceKind, id: string) {
    if (!current || connectedRoom.current !== current) return false
    const prop =
      kind === 'videoinput' ? 'cameraId' : kind === 'audioinput' ? 'microphoneId' : 'speakerId'
    try {
      const changed = await current.switchActiveDevice(kind, id || 'default', Boolean(id))
      if (!changed || connectedRoom.current !== current) throw new Error('Device unavailable')
      selected.current[prop] = id
      setError(null)
      return true
    } catch {
      if (connectedRoom.current === current)
        setError('לא ניתן לעבור להתקן שנבחר. בדקו את החיבור וההרשאות.')
      return false
    }
  }
  return {
    quality: current?.localParticipant.connectionQuality,
    room: current,
    playback,
    status,
    error,
    audioBlocked,
    startAudio,
    switchDevice,
    camera: current?.localParticipant.isCameraEnabled ?? false,
    microphone: current?.localParticipant.isMicrophoneEnabled ?? false,
    openingCamera: opening(Track.Source.Camera),
    openingMicrophone: opening(Track.Source.Microphone),
    setCamera: (on: boolean) => setPublishing(true, on),
    setMicrophone: (on: boolean) => setPublishing(false, on),
    toggleCamera: () => setPublishing(true),
    toggleMicrophone: () => setPublishing(false),
  }
}

// The whole stage shares one set of status listeners. Video rendering is handled
// by VideoFace, so no extra stream is attached for a participant indicator.
export function useMediaActivity(room: Room | null) {
  const [, refresh] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    if (!room) return
    const events = [
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ConnectionQualityChanged,
    ] as const
    for (const event of events) room.on(event, refresh)
    refresh()
    return () => {
      for (const event of events) room.off(event, refresh)
    }
  }, [room])
  return (identity: string) => {
    const p =
      room?.localParticipant.identity === identity
        ? room.localParticipant
        : room?.remoteParticipants.get(identity)
    return {
      camera: Boolean(p?.isCameraEnabled),
      microphone: Boolean(p?.isMicrophoneEnabled),
      speaking: Boolean(p?.isSpeaking),
      weak: p?.connectionQuality === 'poor' || p?.connectionQuality === 'lost',
    }
  }
}

function useTrackEvents(room: Room | null) {
  const [, refresh] = useReducer((n) => n + 1, 0)
  useEffect(() => {
    if (!room) return
    const events = [
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
    ] as const
    for (const event of events) room.on(event, refresh)
    refresh()
    return () => {
      for (const event of events) room.off(event, refresh)
    }
  }, [room])
}

function Camera({ track }: { track: LocalVideoTrack | RemoteVideoTrack }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current!
    track.attach(el)
    return () => {
      track.detach(el)
    }
  }, [track])
  return (
    <video
      ref={ref}
      muted
      autoPlay
      playsInline
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        borderRadius: 'inherit',
        // The shared stage places each avatar at the same side for all viewers.
        // Mirror the displayed image consistently; the raw camera track is untouched.
        transform: 'scaleX(-1)',
        pointerEvents: 'none',
      }}
    />
  )
}

export function VideoFace({ room, identity }: { room: Room | null; identity: string }) {
  useTrackEvents(room)
  if (!room) return null
  const local = room.localParticipant.identity === identity
  const participant = local ? room.localParticipant : room.remoteParticipants.get(identity)
  const publication = participant?.getTrackPublication(Track.Source.Camera)
  if (!publication?.videoTrack || publication.isMuted) return null
  return <Camera track={publication.videoTrack} />
}

function Speaker({ track }: { track: RemoteAudioTrack }) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current!
    track.attach(el)
    return () => {
      track.detach(el)
    }
  }, [track])
  return <audio ref={ref} autoPlay hidden />
}

export function RoomAudio({ room, playback }: {
  room: Room | null
  playback: ReturnType<typeof useRoomPlayback>
}) {
  useTrackEvents(room)
  if (!room) return null
  return (
    <>
      {Array.from(room.remoteParticipants.values(), (participant) => {
        if (!playback.listen && playback.siblings.has(participant.sid)) return null
        const pub = participant.getTrackPublication(Track.Source.Microphone)
        return pub?.audioTrack instanceof RemoteAudioTrack && !pub.isMuted ? (
          <Speaker key={pub.trackSid} track={pub.audioTrack} />
        ) : null
      })}
    </>
  )
}
