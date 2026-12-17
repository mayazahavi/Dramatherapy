import type { Socket } from 'socket.io-client';

// Only an admitted socket with a current media ticket can request a wrapped key.
// The signaling service authenticates peers. LiveKit never gets the room secret.
const algorithm = { name: 'RSA-OAEP', hash: 'SHA-256' };
const binding = (generation: string) => ({
  name: algorithm.name,
  label: new TextEncoder().encode(generation),
});

export function mediaKeys(socket: Socket) {
  let active: { generation: string; secret?: ArrayBuffer } | undefined;
  function clear() {
    if (active?.secret) new Uint8Array(active.secret).fill(0);
    active = undefined;
  }
  async function wrap(
    request: { generation: string; publicKey: ArrayBuffer },
    reply: (result: ArrayBuffer | null) => void,
  ) {
    const owner = active;
    if (!owner?.secret || owner.generation !== request.generation) return reply(null);
    try {
      const key = await crypto.subtle.importKey('spki', request.publicKey, algorithm, false, ['encrypt']);
      const rsa = key.algorithm as RsaHashedKeyAlgorithm;
      if (rsa.modulusLength !== 2048 || rsa.publicExponent.toString() !== '1,0,1') return reply(null);
      const result = await crypto.subtle.encrypt(binding(owner.generation), key, owner.secret);
      reply(active === owner ? result : null);
    } catch {
      reply(null);
    }
  }
  socket.on('media:wrap', wrap);
  socket.on('disconnect', clear);
  return {
    clear,
    dispose() {
      clear();
      socket.off('media:wrap', wrap);
      socket.off('disconnect', clear);
    },
    async receive(generation: string, first: boolean) {
      clear();
      const attempt: NonNullable<typeof active> = { generation };
      active = attempt;
      if (!crypto.subtle) throw Error('Secure context required');
      if (first) {
        attempt.secret = crypto.getRandomValues(new Uint8Array(32)).buffer;
        return attempt.secret;
      }
      const pair = await crypto.subtle.generateKey(
        { ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
        false, ['encrypt', 'decrypt'],
      );
      const publicKey = await crypto.subtle.exportKey('spki', pair.publicKey);
      // A second facilitator can receive their ticket before the first has connected.
      const until = Date.now() + 20000;
      while (socket.connected && active === attempt && Date.now() < until) {
        const wrapped = await socket.timeout(3200).emitWithAck('media:key', { generation, publicKey });
        if (wrapped === 'pending') {
          await new Promise(resolve => setTimeout(resolve, 300));
          continue;
        }
        if (!(wrapped instanceof ArrayBuffer) || wrapped.byteLength !== 256) break;
        const secret = await crypto.subtle.decrypt(binding(generation), pair.privateKey, wrapped);
        if (active !== attempt || secret.byteLength !== 32) break;
        attempt.secret = secret;
        return secret;
      }
      throw Error('No active media key');
    },
  };
}
