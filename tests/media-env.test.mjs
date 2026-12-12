import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaSettings } from '../scripts/media-env.mjs';

const keys = '\r\nLIVEKIT_API_KEY=test\r\nLIVEKIT_API_SECRET="synthetic"';
test('media file reads only the three LiveKit fields with Windows line endings', () => {
  const config = mediaSettings('LIVEKIT_URL=wss://example.livekit.cloud/' + keys +
    '\r\nNODE_OPTIONS=ignored\r\nDATABASE_URL=ignored\r\nVITE_DEBUG=ignored');
  assert.deepEqual(config, {
    LIVEKIT_URL: 'wss://example.livekit.cloud',
    LIVEKIT_API_KEY: 'test',
    LIVEKIT_API_SECRET: 'synthetic',
  });
});
test('reject incomplete settings, unencrypted remote endpoints and embedded credentials', () => {
  for (const bad of ['', keys, 'LIVEKIT_URL=ws://example.test' + keys, 'LIVEKIT_URL=wss://user@host' + keys])
    assert.throws(() => mediaSettings(bad));
});
