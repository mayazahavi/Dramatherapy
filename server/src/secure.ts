import type { IncomingMessage, ServerResponse } from 'node:http'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isAbsolute, join } from 'node:path'

type Preview = { origin: string; host: string; mediaOrigin: string } & (
  | { render: true; port: number }
  | { render: false; certPath: string; keyPath: string }
)
type Config = Record<string, string | undefined>
function checkedUrl(raw: string | undefined) {
  try {
    return new URL(raw ?? '')
  } catch {
    throw new Error('Invalid secure preview service URL')
  }
}
export function previewSettings(env: Config): Preview | null {
  const render = env.STAGE_RENDER === 'yes'
  if (env.STAGE_RENDER !== undefined && !render) throw Error('Unknown hosting mode')
  if (env.RENDER === 'true' && !render) throw Error('Explicit Render mode required')
  if (!render && [env.PUBLIC_ORIGIN, env.STAGE_TLS_CERT, env.STAGE_TLS_KEY].every((v) => v === undefined))
    return null
  const configuredOrigin = env.PUBLIC_ORIGIN ?? (render ? env.RENDER_EXTERNAL_URL : undefined)
  const origin = checkedUrl(configuredOrigin)
  if (origin.protocol !== 'https:' || configuredOrigin !== origin.origin)
    throw new Error('PUBLIC_ORIGIN must be the exact HTTPS origin without a path or trailing slash')
  const certPath = env.STAGE_TLS_CERT,
    keyPath = env.STAGE_TLS_KEY
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error('TLS verification required')
  const media = checkedUrl(env.LIVEKIT_URL)
  if (
    media.protocol !== 'wss:' ||
    !env.LIVEKIT_API_KEY?.trim() ||
    !env.LIVEKIT_API_SECRET?.trim() ||
    media.username ||
    media.password ||
    media.hash ||
    media.search ||
    media.pathname !== '/'
  )
    throw new Error('HTTPS preview requires WSS media credentials')
  const database = checkedUrl(env.DATABASE_URL)
  if (
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !database.hostname ||
    !database.username ||
    !database.password ||
    database.pathname.length < 2 ||
    database.hash ||
    database.search !== '?sslmode=verify-full'
  )
    throw new Error(
      'HTTPS preview requires a PostgreSQL URL with sslmode=verify-full as its only parameter',
    )
  const shared = { origin: origin.origin, host: origin.host, mediaOrigin: media.origin }
  if (render) {
    // Only the explicit platform mode uses upstream TLS and an external bind.
    // Never derive the public origin from untrusted request headers.
    const port = Number(env.PORT)
    // The managed registry holds a session lock. Never fall back to the
    // legacy registry with these credentials or use a transaction pooler.
    const managed = env.STAGE_MANAGED_STAFF === 'yes'
    const user = decodeURIComponent(database.username)
    const runtime = /^stage_runtime(?:\.[a-z0-9-]+)?$/.test(user)
    if (managed !== runtime || managed !== (env.STAGE_ADMIN_SCHEDULING === 'yes') ||
        (managed && database.port !== '5432') ||
        [env.STAGE_MANAGED_STAFF, env.STAGE_ADMIN_SCHEDULING].some(
          flag => flag !== undefined && flag !== 'yes' && flag !== 'no',
        ))
      throw Error('Render managed staff requires explicit scheduling and a dedicated session connection')
    if (env.RENDER !== 'true' || origin.host !== env.RENDER_EXTERNAL_HOSTNAME ||
        (env.RENDER_EXTERNAL_URL !== undefined && origin.origin !== env.RENDER_EXTERNAL_URL) ||
        /^(postgres|supabase_admin)(\.|$)/i.test(user) ||
        !/^[a-z0-9-]+\.onrender\.com$/.test(origin.host) ||
        !Number.isInteger(port) || port < 1024 || port > 65535 ||
        certPath || keyPath || env.STAGE_SHARED_DB !== 'yes' ||
        env.STAGE_LOOPBACK_MEDIA === 'yes' ||
        env.STAGE_STAFF_KEY || env.STAGE_STAFF_KEY_2 || env.STAGE_LOCAL_TEST_PASSWORD)
      throw Error('Render requires a matching service hostname, PORT and shared test registry')
    return { ...shared, render: true, port }
  }
  if (!certPath || !keyPath || !isAbsolute(certPath) || !isAbsolute(keyPath))
    throw new Error('HTTPS preview requires absolute certificate/key paths')
  return { ...shared, render: false, certPath, keyPath }
}
export function allowSocket(preview: Preview | null, port: number, host?: string, origin?: string, webPort?: number) {
  if (preview) return host === preview.host && origin === preview.origin
  const hosts = ['127.0.0.1', 'localhost']
  const local = hosts.some((h) => [4310, 4312, port, webPort].some((n) => host === `${h}:${n}`))
  const origins = hosts.flatMap((h) => [4310, 4311, 4312, webPort].map((n) => `http://${h}:${n}`))
  return local && (origin === undefined || origins.includes(origin))
}

// Snapshot only the build artifacts before serving requests. Request paths never
// become filesystem paths; neither the repository nor .local is a static root.
export function previewHandler(preview: Preview, ready = () => true) {
  const dist = fileURLToPath(new URL('../../web/dist/', import.meta.url))
  const assets = join(dist, 'assets')
  if (!lstatSync(dist).isDirectory() || !lstatSync(assets).isDirectory())
    throw Error('Build the web workspace before starting secure preview')
  const files = new Map<string, { type: string; data: Buffer }>()
  function add(pathName: string, file: string, type: string) {
    if (!lstatSync(file).isFile()) throw Error('Unexpected non-file web artifact')
    files.set(pathName, { type, data: readFileSync(file) })
  }
  add('/', join(dist, 'index.html'), 'text/html; charset=utf-8')
  files.set('/index.html', files.get('/')!)
  const types: Record<string, string> = {
    js: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    woff2: 'font/woff2',
    svg: 'image/svg+xml',
    png: 'image/png',
    webp: 'image/webp',
  }
  for (const name of readdirSync(assets)) {
    const match = /^[a-zA-Z0-9_-]+-[-a-zA-Z0-9_]{6,}\.(js|css|woff2|svg|png|webp)$/.exec(name)
    if (match) add('/assets/' + name, join(assets, name), types[match[1]])
  }
  // Serve only the seven verified MediaPipe assets in the hosted team build.
  if (preview.render) {
    const gesture = (name: string, type: string) =>
      add('/gesture-trial/' + name, join(dist, 'gesture-trial', name), type)
    gesture('vision_bundle.mjs', types.js)
    for (const model of ['face', 'hand']) gesture(model + '_landmarker.task', 'application/octet-stream')
    for (const variant of ['internal', 'nosimd_internal']) {
      gesture('wasm/vision_wasm_' + variant + '.js', types.js)
      gesture('wasm/vision_wasm_' + variant + '.wasm', 'application/wasm')
    }
  }
  return (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()')
    const apiOrigin = preview.mediaOrigin.replace(/^wss:/, 'https:')
    const ws = preview.origin.replace(/^https:/, 'wss:')
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        preview.render ? "script-src 'self' 'wasm-unsafe-eval'" : "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "worker-src 'self' blob:",
        "font-src 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'none'",
        "connect-src 'self' " + ws + ' ' + preview.mediaOrigin + ' ' + apiOrigin,
      ].join('; '),
    )
    if (
      req.headers.host !== preview.host ||
      (req.headers.origin !== undefined && req.headers.origin !== preview.origin)
    ) {
      res.writeHead(403)
      return res.end()
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      return res.end()
    }
    if (req.url === '/healthz' || req.url === '/readyz') {
      res.writeHead(req.url === '/healthz' || ready() ? 204 : 503)
      return res.end()
    }
    const file = files.get((req.url ?? '').split('?')[0])
    if (!file) {
      res.writeHead(404)
      return res.end()
    }
    if (req.url?.startsWith('/gesture-trial/'))
      res.setHeader('Cache-Control', 'private, max-age=3600')
    res.setHeader('Content-Type', file.type)
    res.setHeader('Content-Length', file.data.length)
    res.writeHead(200)
    return res.end(req.method === 'HEAD' ? undefined : file.data)
  }
}
