export interface MediaTicket {
  url: string
  generation: string
  token: string
}
export class StageMedia {
  constructor(env?: Record<string, string | undefined>)
  readonly enabled: boolean
  isCurrent(roomId: string, generation: string): boolean
  activate(roomId: string): void
  ticket(roomId: string, identity: string, authorized: () => boolean): Promise<MediaTicket | null>
  confirm(
    roomId: string,
    identity: string,
    generation: string,
    authorized: () => boolean,
    microphone?: boolean,
  ): Promise<boolean>
  present(roomId: string, identity: string): Promise<boolean>
  remove(roomId: string, identity: string): Promise<void>
  suspend(roomId: string): Promise<void>
}
