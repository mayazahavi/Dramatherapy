import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('offline dev handles missing and damaged gesture assets without replacing files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'head-test-'))
  try {
    const scripts = join(root, 'scripts')
    const target = join(root, 'web', 'public', 'gesture-trial')
    await mkdir(scripts)
    const entry = join(scripts, 'head-assets.mjs')
    await copyFile(new URL('../scripts/head-assets.mjs', import.meta.url), entry)
    const { installHeadAssets, prepareHeadAssets } = await import(pathToFileURL(entry).href)
    const offline = { offline: true }
    await assert.rejects(installHeadAssets(offline), /Missing local asset/)
    assert.equal(await prepareHeadAssets(offline), false)
    await mkdir(target, { recursive: true })
    const file = join(target, 'face_landmarker.task')
    await writeFile(file, 'fixture')
    await assert.rejects(installHeadAssets(offline), /Unexpected local asset/)
    assert.equal(await prepareHeadAssets(offline), false)
    assert.equal(await readFile(file, 'utf8'), 'fixture')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
