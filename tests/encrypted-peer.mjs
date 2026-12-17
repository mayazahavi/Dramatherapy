// Standalone browser fixtures use the same browser key exchange as the UI.
// No static passphrases, no remote worker origin, no recording.
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const exchange = stripTypeScriptTypes(readFileSync(new URL('../web/src/mediaKey.ts', import.meta.url), 'utf8'))
const workerCode = readFileSync(new URL('../node_modules/livekit-client/dist/livekit-client.e2ee.worker.mjs', import.meta.url), 'utf8')
export async function installEncryptedPeer(page) {
  await page.addScriptTag({ type: 'module', content: exchange + '\nwindow.createMediaKeys = mediaKeys' })
  await page.waitForFunction(() => !!window.createMediaKeys)
  await page.evaluate(code => {
    const workerUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    const { Room, RoomEvent, ExternalE2EEKeyProvider } = window.LivekitClient
    window.encryptedPeer = socket => {
      const keys = window.createMediaKeys(socket)
      socket.on('media:ticket', t => { if (!t) keys.clear() })
      return async (ticket, options = {}) => {
        const secret = await keys.receive(ticket.generation, ticket.first)
        const keyProvider = new ExternalE2EEKeyProvider()
        const worker = new Worker(workerUrl, { type: 'module' })
        const room = new Room({ ...options, encryption: { keyProvider, worker } })
        room.on(RoomEvent.Disconnected, () => worker.terminate())
        await keyProvider.setKey(secret)
        await room.setE2EEEnabled(true)
        return room
      }
    }
    window.confirmEncrypted = (socket, room, ticket) => {
      if (!room.isE2EEEnabled || !room.localParticipant.isE2EEEnabled) throw Error('Encryption required')
      socket.emit('media:connected', { generation: ticket.generation, protection: 'e2ee-v1' })
    }
  }, workerCode)
}
