// Start an isolated, loopback-only application. No database, cloud keys or live media.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer as tcpServer } from 'node:net';
import { createServer } from 'vite';
import { root } from './local.mjs';

const key = () => randomBytes(32).toString('base64url');
const keys = [key(), key()];
const selected = process.argv.slice(2);
const port = await new Promise((resolve, reject) => {
  const probe = tcpServer().once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const port = probe.address().port;
    probe.close(() => resolve(port));
  });
});
const backend = spawn(process.execPath, ['server/dist/main.js'], {
  cwd: root,
  env: {
    PATH: process.env.PATH,
    STAGE_PORT: String(port),
    STAGE_STAFF_KEY: keys[0],
    STAGE_STAFF_KEY_2: keys[1],
    STAGE_TRIAL_LLAMA: process.env.STAGE_TEST_LLAMA === 'yes' ? 'yes' : 'no',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let web, test;
function stop() {
  test?.kill();
  backend.kill();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
async function run(name, env = {}, args = ['tests/' + name + '.browser.mjs']) {
  console.log('Testing', name);
  await new Promise((resolve, reject) => {
    test = spawn(process.execPath, args, {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        STAGE_TEST_WEB: '4312',
        STAGE_TEST_KEY: keys[0],
        STAGE_TEST_KEY_2: keys[1],
        ...env,
      },
    });
    test.once('error', reject);
    test.once('exit', (code) => (code === 0 ? resolve() : reject(Error('Failed ' + name))));
  });
  test = undefined;
}
try {
  await new Promise((ok, fail) => {
    const timeout = setTimeout(() => fail(Error('Isolated server timeout')), 30000);
    backend.once('exit', () => {
      clearTimeout(timeout);
      fail(Error('Build the server before running this test'));
    });
    backend.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Stage server ready')) {
        clearTimeout(timeout);
        ok();
      }
    });
  });
  if (selected.length === 0 || selected[0] === '--integration-only') {
    await run(
      'isolated session integration',
      { STAGE_ISOLATED_PORT: String(port), STAGE_ISOLATED_KEY: keys[0] },
      [
        '--test',
        'tests/room.integration.mjs',
        'server/test/director-session.mjs',
        'server/test/dual-session.mjs',
        'server/test/https-preview.mjs',
      ],
    );
  }
  if (selected[0] !== '--integration-only') {
    web = await createServer({
      root: root + 'web',
      configFile: root + 'web/vite.config.ts',
      cacheDir: root + 'node_modules/.vite-qa',
      server: {
        port: 4312,
        host: '127.0.0.1',
        strictPort: true,
        hmr: false,
        proxy: { '/socket.io': { target: 'http://127.0.0.1:' + port, ws: true } },
      },
    });
    await web.listen();
    if (selected.length) {
      for (const name of selected) {
        if (!/^[a-z-]+$/.test(name)) throw Error('Invalid browser test name');
        await run(name);
      }
    } else {
      await run('controller and observer', {}, ['tests/browser.mjs']);
      for (const name of [
        'entrance',
        'child-entry',
        'child-states',
        'account-workshop',
        'direct-stage',
        'direct-art',
        'cast-drag',
        'room-sync',
        'creative-live',
        'session-tools',
        'therapist',
        'meeting-clock',
        'button-focus',
        'ball-pass',
        'audience',
        'actions',
        'direction',
        'scenery',
        'creative',
        'demo-video',
        'design',
        'therapist-states',
        'checklist',
      ])
        await run(name);
      await run('entrance', { STAGE_TEST_MOBILE: 'yes' });
    }
  }
} finally {
  stop();
  await web?.close();
}
