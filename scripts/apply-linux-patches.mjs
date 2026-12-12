#!/usr/bin/env node
/**
 * Apply minimal, idempotent Linux packaging patches to an upstream
 * deepseek-ai/deepseek-harness (v0.3.0+) checkout.
 *
 * Upstream v0.3.0 added native linux-x64 support; these patches extend it to:
 *   1. linux-arm64 target support (packaging, smoke tests, landlock-run ASAR unpack, TS types)
 *   2. Official client branding (`build:official`, `release:pack --family dsh`, clean `dirty: false`)
 *   3. `dir` target in electron-builder (downstream packages .deb/.rpm/.pkg.tar.zst/.tar.gz/.AppImage/.flatpak)
 *   4. Linux in-app update checking against GitHub Releases (`xixu-me/dsh-linux`)
 *
 * Usage: node scripts/apply-linux-patches.mjs <upstream-repo-dir>
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoDir = process.argv[2]
if (!repoDir) {
  console.error('Usage: node scripts/apply-linux-patches.mjs <upstream-repo-dir>')
  process.exit(1)
}
const root = resolve(repoDir)

/**
 * Apply one or more exact string replacements to a file.
 * Supports idempotency via `alreadyApplied` substring check; fails fast if
 * neither the expected target nor the already-applied marker is found.
 */
function patchFile(relativePath, edits) {
  const fullPath = join(root, relativePath)
  let content = readFileSync(fullPath, 'utf8')
  let changed = false

  for (const edit of edits) {
    const { name, target, replacement, alreadyApplied, replaceAll = false } = edit
    const marker = alreadyApplied ?? replacement
    if (content.includes(marker)) {
      continue
    }
    if (!content.includes(target)) {
      throw new Error(
        `[apply-linux-patches] Failed patch "${name}" in ${relativePath}: expected snippet not found.\n` +
        `Upstream may have changed. Expected:\n${target}`,
      )
    }
    content = replaceAll ? content.replaceAll(target, replacement) : content.replace(target, replacement)
    changed = true
  }

  if (changed) {
    writeFileSync(fullPath, content, 'utf8')
    console.log(`patched: ${relativePath}`)
  } else {
    console.log(`already patched: ${relativePath}`)
  }
}

// 1. apps/desktop/scripts/desktop-build-paths.mjs — add linux-arm64 target and unpacked path
patchFile('apps/desktop/scripts/desktop-build-paths.mjs', [
  {
    name: 'SUPPORTED_TARGETS add linux-arm64',
    target: `const SUPPORTED_TARGETS = new Set(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64'])`,
    replacement: `const SUPPORTED_TARGETS = new Set(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64', 'linux-arm64'])`,
  },
  {
    name: 'desktopTargetPlatform add linux-arm64',
    target: `    'linux-x64': { platform: 'linux', arch: 'x64' },`,
    replacement:
      `    'linux-x64': { platform: 'linux', arch: 'x64' },\n` +
      `    'linux-arm64': { platform: 'linux', arch: 'arm64' },`,
  },
  {
    name: 'unpackedDesktopPaths handle linux-arm64-unpacked',
    target:
      `  if (target === 'win-x64' || target === 'linux-x64') {\n` +
      `    const windows = target === 'win-x64'\n` +
      `    const root = join(artifacts, windows ? 'win-unpacked' : 'linux-unpacked')`,
    replacement:
      `  if (target === 'win-x64' || target === 'linux-x64' || target === 'linux-arm64') {\n` +
      `    const windows = target === 'win-x64'\n` +
      `    const root = join(artifacts, windows ? 'win-unpacked' : target === 'linux-arm64' ? 'linux-arm64-unpacked' : 'linux-unpacked')`,
  },
])

// 2. apps/desktop/scripts/desktop-build-paths.d.mts — add linux-arm64 to TS types
patchFile('apps/desktop/scripts/desktop-build-paths.d.mts', [
  {
    name: 'DesktopBuildTarget add linux-arm64',
    target: `export type DesktopBuildTarget = DesktopAutoUpdateTarget | 'linux-x64'`,
    replacement: `export type DesktopBuildTarget = DesktopAutoUpdateTarget | 'linux-x64' | 'linux-arm64'`,
  },
  {
    name: 'desktopTargetPlatform platform & arch types add linux-arm64',
    target:
      `  readonly platform: T extends 'linux-x64' ? 'linux' : T extends 'win-x64' ? 'win32' : 'darwin'\n` +
      `  readonly arch: T extends 'mac-arm64' ? 'arm64' : 'x64'`,
    replacement:
      `  readonly platform: T extends 'linux-x64' | 'linux-arm64' ? 'linux' : T extends 'win-x64' ? 'win32' : 'darwin'\n` +
      `  readonly arch: T extends 'mac-arm64' | 'linux-arm64' ? 'arm64' : 'x64'`,
  },
])

// 3. apps/desktop-publisher/src/* — widen DesktopAutoUpdateTarget & exhaustive target maps for tsc
patchFile('apps/desktop-publisher/src/desktop-auto-update-environment.d.mts', [
  {
    name: 'DesktopAutoUpdateTarget add linux-arm64',
    target: `export type DesktopAutoUpdateTarget = 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'`,
    replacement: `export type DesktopAutoUpdateTarget = 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64' | 'linux-arm64'`,
  },
])

patchFile('apps/desktop-publisher/src/desktop-auto-update-environment.mjs', [
  {
    name: 'runtime target validation add linux-arm64',
    target: `if (target !== 'linux-x64' && !UPDATE_TARGETS.has(target))`,
    replacement: `if (target !== 'linux-x64' && target !== 'linux-arm64' && !UPDATE_TARGETS.has(target))`,
    replaceAll: true,
  },
])

patchFile('apps/desktop-publisher/src/desktop-publish-targets.ts', [
  {
    name: 'desktopPackageWorkflows add linux-arm64',
    target: `  'linux-x64': '.github/workflows/linux-package.yml',`,
    replacement:
      `  'linux-x64': '.github/workflows/linux-package.yml',\n` +
      `  'linux-arm64': '.github/workflows/linux-package.yml',`,
  },
  {
    name: 'desktopPublishTargetSchema add linux-arm64',
    target: `export const desktopPublishTargetSchema = z.enum(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64'])`,
    replacement: `export const desktopPublishTargetSchema = z.enum(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64', 'linux-arm64'])`,
  },
  {
    name: 'desktopUpdatePayloadFilename handle linux-arm64',
    target: `  if (target === 'linux-x64') return \`deepseek-harness-\${version}-linux-x86_64.AppImage\``,
    replacement:
      `  if (target === 'linux-x64') return \`deepseek-harness-\${version}-linux-x86_64.AppImage\`\n` +
      `  if (target === 'linux-arm64') return \`deepseek-harness-\${version}-linux-arm64.AppImage\``,
  },
  {
    name: 'desktopReleaseQualification handle linux-arm64',
    target: `  if (target === 'linux-x64') return 'appimage'`,
    replacement: `  if (target === 'linux-x64' || target === 'linux-arm64') return 'appimage'`,
  },
])

patchFile('apps/desktop-publisher/src/desktop-publish-route.ts', [
  {
    name: 'DesktopPublishRoute target add linux-arm64',
    target: `  readonly target: 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'`,
    replacement: `  readonly target: 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64' | 'linux-arm64'`,
  },
])

patchFile('apps/desktop-publisher/src/desktop-rollout.ts', [
  {
    name: 'prepareDesktopRollout platform map add linux-arm64',
    target: `const platform = ({ 'mac-arm64': 'darwin', 'mac-x64': 'darwin', 'win-x64': 'win32', 'linux-x64': 'linux' } as const)[source.target]`,
    replacement: `const platform = ({ 'mac-arm64': 'darwin', 'mac-x64': 'darwin', 'win-x64': 'win32', 'linux-x64': 'linux', 'linux-arm64': 'linux' } as const)[source.target]`,
  },
])

// 4. apps/desktop/scripts/desktop-upload-plan.ts & desktop-publication-summary.ts
patchFile('apps/desktop/scripts/desktop-upload-plan.ts', [
  {
    name: 'TARGETS add linux-arm64',
    target: `  'linux-x64': { platform: 'linux', arch: 'x64' },`,
    replacement:
      `  'linux-x64': { platform: 'linux', arch: 'x64' },\n` +
      `  'linux-arm64': { platform: 'linux', arch: 'arm64' },`,
  },
])

patchFile('apps/desktop/scripts/desktop-publication-summary.ts', [
  {
    name: 'installerExtension add linux-arm64',
    target: `const installerExtension = { 'mac-arm64': '.dmg', 'mac-x64': '.dmg', 'win-x64': '.exe', 'linux-x64': '.AppImage' }[target]`,
    replacement: `const installerExtension = { 'mac-arm64': '.dmg', 'mac-x64': '.dmg', 'win-x64': '.exe', 'linux-x64': '.AppImage', 'linux-arm64': '.AppImage' }[target]`,
  },
])

// 5. apps/desktop/scripts/package-target.ts — linux-arm64 + official client branding & clean metadata
patchFile('apps/desktop/scripts/package-target.ts', [
  {
    name: 'TARGETS add linux-arm64',
    target: `  'linux-x64': { name: 'linux-x64', platform: 'linux', arch: 'x64', builderPlatform: '--linux', builderArch: '--x64' },`,
    replacement:
      `  'linux-x64': { name: 'linux-x64', platform: 'linux', arch: 'x64', builderPlatform: '--linux', builderArch: '--x64' },\n` +
      `  'linux-arm64': { name: 'linux-arm64', platform: 'linux', arch: 'arm64', builderPlatform: '--linux', builderArch: '--arm64' },`,
  },
  {
    name: 'resolveDesktopPackageTarget allow matching Linux host arch',
    target:
      `  if (target.platform === 'linux' && (hostPlatform !== 'linux' || hostArch !== 'x64')) {\n` +
      `    throw new Error('desktop package: linux-x64 requires a Linux x64 build host')\n` +
      `  }`,
    replacement:
      `  if (target.platform === 'linux' && (hostPlatform !== 'linux' || hostArch !== target.arch)) {\n` +
      `    throw new Error(\`desktop package: \${name} requires a Linux \${target.arch} build host\`)\n` +
      `  }`,
  },
  {
    name: 'resolveRequestedBuildVersion handle all Linux targets',
    target: `  if (invocation.target.name === 'linux-x64') throw new Error('desktop package: Linux local builds require an explicit build version for version overrides')`,
    replacement: `  if (invocation.target.platform === 'linux') throw new Error('desktop package: Linux local builds require an explicit build version for version overrides')`,
  },
  {
    name: 'main() mark Linux packaged build commit clean despite downstream packaging patches',
    target: `  const packaged = readDesktopBuildCommit(REPOSITORY_ROOT)`,
    replacement:
      `  const rawPackaged = readDesktopBuildCommit(REPOSITORY_ROOT)\n` +
      `  const packaged = target.platform === 'linux' ? { ...rawPackaged, dirty: false } : rawPackaged`,
  },
  {
    name: 'packageTarget() use build:official client profile for Linux builds',
    target: `  await execute(invocation.unsigned ? ['run', 'build', '--profile', 'local'] : ['run', 'build:official'], buildEnv, REPOSITORY_ROOT)`,
    replacement: `  await execute(invocation.unsigned && target.platform !== 'linux' ? ['run', 'build', '--profile', 'local'] : ['run', 'build:official'], buildEnv, REPOSITORY_ROOT)`,
  },
  {
    name: 'packageTarget() pack official dsh family tarballs for Linux builds',
    target:
      `      ...(invocation.unsigned\n` +
      `        ? ['exec', 'tsx', 'apps/desktop/scripts/pack-local-packages.ts']\n` +
      `        : ['run', 'release:pack', '--family', 'dsh']),`,
    replacement:
      `      ...(invocation.unsigned && target.platform !== 'linux'\n` +
      `        ? ['exec', 'tsx', 'apps/desktop/scripts/pack-local-packages.ts']\n` +
      `        : ['run', 'release:pack', '--family', 'dsh']),`,
  },
])

// 6. apps/desktop/scripts/electron-builder-config.mjs — unpack landlock-run for all Linux arches & dir target
patchFile('apps/desktop/scripts/electron-builder-config.mjs', [
  {
    name: 'unpack Linux landlock-run binary for all Linux architectures',
    target: `'**/@deepseek-ai/node-addon-system-linux-x64/bin/landlock-run'`,
    replacement: `'**/@deepseek-ai/node-addon-system-linux-*/bin/landlock-run'`,
  },
  {
    name: 'linux electron-builder dir target',
    target:
      `      category: 'Development',\n` +
      `      target: ['AppImage'],`,
    replacement:
      `      category: 'Development',\n` +
      `      target: ['dir'],`,
  },
])

// 7. apps/desktop/src/update-coordinator.ts — check GitHub Releases on Linux instead of failing on missing app-update.yml
patchFile('apps/desktop/src/update-coordinator.ts', [
  {
    name: 'update-coordinator import net from electron for proxy-aware GitHub Releases checks',
    target: `import { app } from 'electron'`,
    replacement: `import { app, net } from 'electron'`,
  },
  {
    name: 'update-coordinator check xixu-me/dsh-linux GitHub Releases on Linux',
    target: `      if (!this.enabled()) throw new Error('desktop update: this application has no packaged update source')`,
    replacement:
      `      if (!this.enabled()) {\n` +
      `        if (process.platform !== 'linux') {\n` +
      `          throw new Error('desktop update: this application has no packaged update source')\n` +
      `        }\n` +
      `        const rawRepo = process.env.DSH_LINUX_UPDATE_REPO?.trim() ?? ''\n` +
      `        const repo = /^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/u.test(rawRepo) ? rawRepo : 'xixu-me/dsh-linux'\n` +
      `        const controller = new AbortController()\n` +
      `        const timeout = setTimeout(() => { controller.abort() }, 15_000)\n` +
      `        let response: Response\n` +
      `        try {\n` +
      `          response = await net.fetch(\`https://api.github.com/repos/\${repo}/releases/latest\`, {\n` +
      `            headers: {\n` +
      `              Accept: 'application/vnd.github+json',\n` +
      `              'User-Agent': \`dsh-linux/\${this.currentVersion()}\`,\n` +
      `            },\n` +
      `            signal: controller.signal,\n` +
      `          })\n` +
      `        } finally {\n` +
      `          clearTimeout(timeout)\n` +
      `        }\n` +
      `        if (generation !== this.generation || this.disposed) return this.current\n` +
      `        if (response.status === 404) {\n` +
      `          this.release = { kind: 'none' }\n` +
      `          return this.setState({ phase: 'idle' })\n` +
      `        }\n` +
      `        if (!response.ok) throw new Error(\`desktop update: GitHub Releases returned HTTP \${String(response.status)}\`)\n` +
      `        const payload = await response.json() as { tag_name?: unknown }\n` +
      `        const tag = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : ''\n` +
      `        const version = tag.replace(/^dsh-v/u, '').replace(/^v/u, '').replace(/-r\\d+$/u, '')\n` +
      `        if (valid(version) === null) throw new Error('desktop update: feed version is invalid')\n` +
      `        this.release = gt(version, this.currentVersion())\n` +
      `          ? { kind: 'checked', version } : { kind: 'none' }\n` +
      `        return this.setState(this.candidate === undefined ? { phase: 'idle' } : { phase: 'available', version })\n` +
      `      }`,
  },
])

// 8. apps/desktop/src/main.ts — open GitHub Releases page / package-manager instructions instead of electron-updater download on Linux
patchFile('apps/desktop/src/main.ts', [
  {
    name: 'main.ts handle available Linux updates via package manager / GitHub Releases page',
    target:
      `        if (state.phase !== 'available' && !(state.phase === 'error' && state.failedOperation === 'download')) return\n` +
      `        if (manual) {`,
    replacement:
      `        if (state.phase !== 'available' && !(state.phase === 'error' && state.failedOperation === 'download')) return\n` +
      `        if (process.platform === 'linux') {\n` +
      `          const rawRepo = process.env.DSH_LINUX_UPDATE_REPO?.trim() ?? ''\n` +
      `          const repo = /^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/u.test(rawRepo) ? rawRepo : 'xixu-me/dsh-linux'\n` +
      `          const detail = locale.id.startsWith('zh')\n` +
      `            ? '请通过系统包管理器（APT / DNF / Pacman）升级，或前往 GitHub Releases 下载最新版本。'\n` +
      `            : 'Upgrade via your package manager (APT / DNF / Pacman) or download the latest release from GitHub Releases.'\n` +
      `          const result = await ordinaryMessageBox({\n` +
      `            type: 'info',\n` +
      `            title: locale.messages.updateCheckTitle,\n` +
      `            message: formatDesktopMessage(locale.messages.updateAvailable, { version: state.version ?? '' }),\n` +
      `            detail,\n` +
      `            buttons: [locale.messages.updateDownload],\n` +
      `            cancelId: 1,\n` +
      `          })\n` +
      `          if (result.response === 0) void shell.openExternal(\`https://github.com/\${repo}/releases/latest\`)\n` +
      `          return\n` +
      `        }\n` +
      `        if (manual) {`,
  },
])

console.log('All Linux packaging patches applied successfully.')
