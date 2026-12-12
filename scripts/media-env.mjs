import { parseEnv } from 'node:util';

// Never import database credentials, Vite settings or process options from this file.
export function mediaSettings(text) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = parseEnv(text);
  if (![LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET].every((v) => v && !/\s/.test(v)))
    throw Error('Missing or invalid LiveKit settings');
  const u = new URL(LIVEKIT_URL);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (!(u.protocol === 'wss:' || (local && u.protocol === 'ws:')) ||
      u.username || u.password || u.search || u.hash || u.pathname !== '/')
    throw Error('Invalid LiveKit endpoint');
  return { LIVEKIT_URL: u.origin, LIVEKIT_API_KEY, LIVEKIT_API_SECRET };
}
