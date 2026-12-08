import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

const REPO_ROOT = resolve(import.meta.dirname, '..')

test('toolchain.lock.json pins valid versions, SHA-256 digests, and Docker image digests', () => {
  const lock = JSON.parse(readFileSync(join(REPO_ROOT, 'toolchain.lock.json'), 'utf8'))
  assert.equal(lock.schemaVersion, 1)
  assert.match(lock.node, /^\d+\.\d+\.\d+$/u, 'node must be pinned to an exact semver')
  assert.match(lock.gpgFingerprint, /^[0-9A-F]{40}$/u, 'gpgFingerprint must be a 40-char uppercase hex fingerprint')

  for (const [name, tool] of Object.entries(lock.tools)) {
    assert.ok(tool.version && tool.version !== 'continuous' && tool.version !== 'latest', `${name} must use an explicit version`)
    for (const [arch, target] of Object.entries(tool.targets)) {
      assert.match(target.url, /^https:\/\//u, `${name}.${arch} must use HTTPS`)
      assert.match(target.sha256, /^[0-9a-f]{64}$/u, `${name}.${arch} must pin a 64-char SHA-256`)
    }
  }

  for (const [name, image] of Object.entries(lock.dockerImages)) {
    assert.match(image, /@sha256:[0-9a-f]{64}$/u, `dockerImages.${name} must be pinned by digest`)
  }
})

test('all GitHub Actions workflows pin third-party actions to 40-char commit SHAs and minimize top-level permissions', () => {
  const workflowsDir = join(REPO_ROOT, '.github', 'workflows')
  const files = readdirSync(workflowsDir).filter(f => f.endsWith('.yml'))
  assert.ok(files.length >= 4)

  for (const file of files) {
    const content = readFileSync(join(workflowsDir, file), 'utf8')

    // Top-level permissions must be contents: read only
    const topPermMatch = content.match(/^permissions:\n((?:  .+\n)+)/mu)
    assert.ok(topPermMatch, `${file} must declare top-level permissions`)
    assert.equal(
      topPermMatch[1].trim(),
      'contents: read',
      `${file} top-level permissions must be strictly contents: read`,
    )

    // Every remote `uses:` must pin a 40-char commit SHA
    for (const match of content.matchAll(/uses:\s+([^\s#]+)/gu)) {
      const ref = match[1]
      if (ref.startsWith('./')) continue
      assert.match(
        ref,
        /@[0-9a-f]{40}$/u,
        `${file} uses unpinned action reference: ${ref}`,
      )
    }
  }
})

test('generate-repos.mjs refuses to publish unsigned repositories', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-test-repos-'))
  try {
    const res = spawnSync(
      process.execPath,
      [
        join(REPO_ROOT, 'scripts', 'generate-repos.mjs'),
        '--assets-dir', tmp,
        '--pages-dir', join(tmp, 'pages'),
        '--repo', 'xixu-me/dsh-linux',
        '--tag', 'dsh-v0.0.0',
        '--version', '0.0.0',
        '--gpg-key-id', '',
      ],
      { encoding: 'utf8' },
    )
    assert.notEqual(res.status, 0, 'generate-repos.mjs must fail when --gpg-key-id is empty')
    assert.match(res.stderr, /Refusing to publish unsigned repositories/u)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('generate-repos.mjs contains no insecure unsigned fallbacks or SKIP checksums', () => {
  const src = readFileSync(join(REPO_ROOT, 'scripts', 'generate-repos.mjs'), 'utf8')
  assert.ok(!src.includes('Trusted: yes'), 'APT must not fall back to Trusted: yes')
  assert.ok(!src.includes('gpgcheck=0'), 'RPM must enforce gpgcheck=1')
  assert.ok(!src.includes('Optional TrustAll'), 'Pacman must require GPG verification')
  assert.ok(!src.includes("'SKIP'"), 'AUR PKGBUILD must not fall back to SKIP checksums')
})

test('apply-linux-patches.mjs fails fast when upstream snippets do not match', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-test-patch-'))
  try {
    const targetFile = join(tmp, 'apps', 'desktop', 'scripts', 'desktop-build-paths.mjs')
    spawnSync('mkdir', ['-p', join(tmp, 'apps', 'desktop', 'scripts')])
    writeFileSync(targetFile, '// unexpected upstream content\n', 'utf8')

    const res = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts', 'apply-linux-patches.mjs'), tmp],
      { encoding: 'utf8' },
    )
    assert.notEqual(res.status, 0, 'apply-linux-patches.mjs must fail fast on mismatch')
    assert.match(res.stderr, /expected snippet not found/u)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
