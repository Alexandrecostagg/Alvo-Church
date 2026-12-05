'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { Readable } = require('node:stream')
const { createRequire } = require('node:module')
const firebaseRequire = createRequire(require.resolve('firebase-tools/package.json'))
const gypRequire = createRequire(firebaseRequire.resolve('re2/package.json'))
const gypRoot = path.dirname(gypRequire.resolve('node-gyp/package.json'))
const tar = createRequire(path.join(gypRoot, 'package.json'))('tar')
const version = '22.0.0'
const archiveName = `node-v${version}-headers.tar.gz`
const options = { timeout: 10000, skip: process.platform === 'win32' }

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'alvo-tar-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const source = path.join(root, 'source')
  await fs.mkdir(path.join(source, `node-v${version}/include/node`), { recursive: true })
  await fs.writeFile(path.join(source, `node-v${version}/include/node/node.h`), '// synthetic header')
  await fs.writeFile(path.join(source, `node-v${version}/common.gypi`), '{}')
  await fs.writeFile(path.join(source, `node-v${version}/ignored.txt`), 'not a header')
  const file = path.join(root, archiveName)
  await tar.create({ file, cwd: source, gzip: true }, [`node-v${version}`])
  const archive = await fs.readFile(file)
  const devDir = path.join(root, 'headers')
  const gyp = { opts: { target: version, disturl: 'https://headers.example.invalid' }, devDir,
    package: { installVersion: 11 }, commands: { remove: async ([v]) => {
      assert.equal(v, version)
      await fs.rm(path.join(devDir, v), { recursive: true, force: true })
    } } }
  return { root, source, file, archive, gyp, installed: path.join(devDir, version) }
}

async function installWithDownload(f, mode) {
  const downloadPath = path.join(gypRoot, 'lib/download.js')
  const installPath = path.join(gypRoot, 'lib/install.js')
  const oldDownload = require.cache[downloadPath]
  const oldInstall = require.cache[installPath]
  const digest = crypto.createHash('sha256').update(f.archive).digest('hex')
  const urls = []
  const download = async (_, url) => {
    assert.equal(new URL(url).hostname, 'headers.example.invalid')
    urls.push(url)
    if (url.endsWith('/SHASUMS256.txt')) return { status: 200, text: async () => `${mode === 'checksum' ? '0'.repeat(64) : digest}  ${archiveName}\n` }
    assert.ok(url.endsWith('/' + archiveName))
    const input = mode === 'stream-error' ? (async function* () { yield f.archive.subarray(0, 16); throw new Error('fixture stream interrupted') })() : [f.archive]
    return { status: 200, body: Readable.from(input) }
  }
  require.cache[downloadPath] = { id: downloadPath, filename: downloadPath, loaded: true, exports: { download } }
  delete require.cache[installPath]
  try { await require(installPath)(f.gyp, []) }
  finally {
    if (oldDownload) require.cache[downloadPath] = oldDownload; else delete require.cache[downloadPath]
    if (oldInstall) require.cache[installPath] = oldInstall; else delete require.cache[installPath]
  }
  return urls
}

test('node-gyp installs streamed headers with checksum and entry filtering', options, async t => {
  const f = await fixture(t)
  const urls = await installWithDownload(f, 'valid')
  assert.equal(urls.length, 2)
  assert.equal(await fs.readFile(path.join(f.installed, 'include/node/node.h'), 'utf8'), '// synthetic header')
  assert.equal(await fs.readFile(path.join(f.installed, 'installVersion'), 'utf8'), '11\n')
  await assert.rejects(fs.access(path.join(f.installed, 'ignored.txt')))
})
test('node-gyp rejects an incorrect checksum and rolls back', options, async t => {
  const f = await fixture(t)
  await assert.rejects(installWithDownload(f, 'checksum'), /not match remote/)
  await assert.rejects(fs.access(f.installed))
})
test('node-gyp propagates a broken download and rolls back', options, async t => {
  const f = await fixture(t)
  await assert.rejects(installWithDownload(f, 'stream-error'), /fixture stream interrupted/)
  await assert.rejects(fs.access(f.installed))
})
test('node-gyp preserves extraction of an explicitly supplied local archive', options, async t => {
  const f = await fixture(t)
  f.gyp.opts.tarball = f.file
  await require(path.join(gypRoot, 'lib/install.js'))(f.gyp, [])
  assert.equal(await fs.readFile(path.join(f.installed, 'include/node/node.h'), 'utf8'), '// synthetic header')
})
test('Firebase App Hosting creates a readable local archive with tar 8', { timeout: 10000 }, async t => {
  const f = await fixture(t)
  const util = firebaseRequire('./lib/deploy/apphosting/util.js')
  const archive = await util.createLocalBuildTarArchive({ backendId: 'synthetic-test', localBuild: true }, f.source, [`node-v${version}`])
  t.after(() => fs.rm(archive, { force: true }))
  const entries = []
  await tar.list({ file: archive, onEntry: entry => { entries.push(entry.path) } })
  assert.ok(entries.some(name => name.endsWith('/node.h')))
})
