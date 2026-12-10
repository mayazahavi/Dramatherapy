import React, { useEffect, useRef, useState, useReducer } from 'react'
import {
  Room,
  RoomEvent,
  Track,
  type RemoteAudioTrack,
  type LocalAudioTrack,
  type LocalVideoTrack,
  type RemoteVideoTrack,
} from 'livekit-client'
import type { MediaTicket } from './server.js'

export type { MediaTicket }
type Status = 'off' | 'connecting' | 'connected' | 'failed'
type Notify = (generation: string) => void
type Devices = { cameraId?: string; microphoneId?: string; speakerId?: string }

// Wait for explicit clicks before accessing a camera or microphone. Never persist a ticket.
export function useStageMedia(
  ticket: MediaTicket | null | undefined,
  active: boolean,
  onConnected: Notify,
  onLost?: Notify,
  devices?: Devices,
) {
  const [room, setRoom] = useState<Room | null>(null)
  const [status, setStatus] = useState<Status>('off')
  const [error, setError] = useState<string | null>(null)
  const [audioBlocked, setBlocked] = useState(false)
  const pending = useRef(new Set<string>())
  const connectedRoom = useRef<Room | null>(null)
  const [, refresh] = useReducer((n) => n + 1, 0)
  const handlers = useRef({ onConnected, onLost })
  const selected = useRef<Devices>({ ...devices })
  useEffect(() => {
    selected.current = { ...devices }
  }, [devices?.cameraId, devices?.microphoneId, devices?.speakerId])
  handlers.current = { onConnected, onLost }
  const { generation, url, token } = ticket ?? {}

  useEffect(() => {
    setRoom(null)
    setError(null)
    setBlocked(false)
    if (!active || !token || !url || !generation) {
      setStatus('off')
      return
    }
    setStatus('connecting')
    const instance = new Room({
      dynacast: true,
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
      void instance.disconnect()
      handlers.current.onLost?.(generation)
    }
    const deadline = setTimeout(fail, 15000)
    const permissions = () => {
      if (closed) return
      const grants = instance.localParticipant.permissions
      if (grants?.canPublish && grants.canSubscribe) {
        clearTimeout(deadline)
        connectedRoom.current = instance
        setRoom(instance)
        setStatus('connected')
        setBlocked(!instance.canPlaybackAudio)
      }
    }
    instance
      .on(RoomEvent.ParticipantPermissionsChanged, permissions)
      .on(RoomEvent.Disconnected, fail)
      .on(RoomEvent.Reconnecting, fail)
      .on(RoomEvent.AudioPlaybackStatusChanged, (playing) => {
        if (!closed) setBlocked(!playing)
      })
      .on(RoomEvent.LocalTrackPublished, refresh)
      .on(RoomEvent.LocalTrackUnpublished, refresh)
      .on(RoomEvent.TrackMuted, refresh)
      .on(RoomEvent.TrackUnmuted, refresh)
    // A deferred start lets StrictMode discard the first effect before opening a second socket.
    void Promise.resolve()
      .then(async () => {
        if (closed) return
        await instance.connect(url, token)
        if (closed) {
          await instance.disconnect()
          return
        }
        handlers.current.onConnected(generation)
        permissions()
      })
      .catch(fail)
    return () => {
      closed = true
      connectedRoom.current = null
      clearTimeout(deadline)
      instance.removeAllListeners()
      void instance.disconnect()
    }
  }, [active, url, token, generation])

  const current = active && ticket && status === 'connected' ? room : null
  async function toggle(camera: boolean) {
    if (!current || connectedRoom.current !== current) return
    const local = current.localParticipant
    const source = camera ? Track.Source.Camera : Track.Source.Microphone
    if (pending.current.has(source)) return
    pending.current.add(source)
    setError(null)
    try {
      const published = local.getTrackPublication(source)?.track
      if (published) {
        await local.unpublishTrack(published, true)
      } else {
        // Ask for the device first. This avoids reserving an audio publication
        // on the SFU while the user is still deciding about browser permission.
        const preferred = camera ? selected.current.cameraId : selected.current.microphoneId
        const options = preferred ? { deviceId: { exact: preferred } } : true
        const [track] = await local.createTracks(camera ? { video: options } : { audio: options })
        if (!track) throw new Error('No device track')
        if (connectedRoom.current !== current) {
          track.stop()
          return
        }
        try {
          await local.publishTrack(track, { source })
        } catch (error) {
          track.stop()
          throw error
        }
        if (connectedRoom.current !== current) {
          track.stop()
          return
        }
      }
      refresh()
    } catch {
      if (connectedRoom.current === current) {
        setError(
          camera
            ? 'אין גישה למצלמה. בדקו את הרשאות הדפדפן.'
            : 'אין גישה למיקרופון. בדקו את הרשאות הדפדפן.',
        )
      }
    } finally {
      pending.current.delete(source)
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
    room: current,
    status,
    error,
    audioBlocked,
    startAudio,
    switchDevice,
    camera: current?.localParticipant.isCameraEnabled ?? false,
    microphone: current?.localParticipant.isMicrophoneEnabled ?? false,
    toggleCamera: () => toggle(true),
    toggleMicrophone: () => toggle(false),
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

function Camera({ track, local }: { track: LocalVideoTrack | RemoteVideoTrack; local: boolean }) {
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
        transform: local ? 'scaleX(-1)' : undefined,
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
  return <Camera track={publication.videoTrack} local={local} />
}

function Speaker({ track }: { track: RemoteAudioTrack | LocalAudioTrack }) {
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

export function RoomAudio({ room }: { room: Room | null }) {
  useTrackEvents(room)
  if (!room) return null
  return (
    <>
      {Array.from(room.remoteParticipants.values(), (participant) => {
        const pub = participant.getTrackPublication(Track.Source.Microphone)
        return pub?.audioTrack && !pub.isMuted ? (
          <Speaker key={pub.trackSid} track={pub.audioTrack} />
        ) : null
      })}
    </>
  )
}
