#!/usr/bin/env node
/**
 * Apply minimal, idempotent Linux packaging patches to an upstream
 * deepseek-ai/deepseek-harness checkout.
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

// 1. apps/desktop/scripts/desktop-build-paths.mjs
patchFile('apps/desktop/scripts/desktop-build-paths.mjs', [
  {
    name: 'SUPPORTED_TARGETS add linux targets',
    target: `const SUPPORTED_TARGETS = new Set(['mac-arm64', 'mac-x64', 'win-x64'])`,
    replacement: `const SUPPORTED_TARGETS = new Set(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64', 'linux-arm64'])`,
  },
  {
    name: 'desktopTargetPlatform add linux targets',
    target: `    'win-x64': { platform: 'win32', arch: 'x64' },\n  })`,
    replacement:
      `    'win-x64': { platform: 'win32', arch: 'x64' },\n` +
      `    'linux-x64': { platform: 'linux', arch: 'x64' },\n` +
      `    'linux-arm64': { platform: 'linux', arch: 'arm64' },\n  })`,
  },
])

// 2. apps/desktop/scripts/desktop-build-paths.d.mts
patchFile('apps/desktop/scripts/desktop-build-paths.d.mts', [
  {
    name: 'desktopTargetPlatform platform union',
    target: `readonly platform: 'darwin' | 'win32'`,
    replacement: `readonly platform: 'darwin' | 'win32' | 'linux'`,
  },
])

// 2b. Widen DesktopAutoUpdateTarget & publisher schemas for TypeScript compilation
patchFile('apps/desktop-publisher/src/desktop-auto-update-environment.d.mts', [
  {
    name: 'DesktopAutoUpdateTarget add linux targets',
    target: `export type DesktopAutoUpdateTarget = 'mac-arm64' | 'mac-x64' | 'win-x64'`,
    replacement: `export type DesktopAutoUpdateTarget = 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64' | 'linux-arm64'`,
  },
])

patchFile('apps/desktop-publisher/src/desktop-publish-targets.ts', [
  {
    name: 'desktopPackageWorkflows add linux targets',
    target: `  'win-x64': '.github/workflows/windows-package.yml',\n} as const`,
    replacement:
      `  'win-x64': '.github/workflows/windows-package.yml',\n` +
      `  'linux-x64': '.github/workflows/build-and-release.yml',\n` +
      `  'linux-arm64': '.github/workflows/build-and-release.yml',\n` +
      `} as const`,
  },
  {
    name: 'targetSchema add linux targets',
    target: `const targetSchema = z.enum(['mac-arm64', 'mac-x64', 'win-x64'])`,
    replacement: `const targetSchema = z.enum(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64', 'linux-arm64'])`,
  },
])

patchFile('apps/desktop-publisher/src/desktop-release-store.ts', [
  {
    name: 'sourceSchema target enum add linux targets',
    target: `  target: z.enum(['mac-arm64', 'mac-x64', 'win-x64']),`,
    replacement: `  target: z.enum(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64', 'linux-arm64']),`,
  },
])

patchFile('apps/desktop-publisher/src/desktop-publish-route.ts', [
  {
    name: 'route target enum add linux targets',
    target: `target: z.enum(['mac-arm64', 'mac-x64', 'win-x64'])`,
    replacement: `target: z.enum(['mac-arm64', 'mac-x64', 'win-x64', 'linux-x64', 'linux-arm64'])`,
  },
  {
    name: 'route target type union add linux targets',
    target: `readonly target: 'mac-arm64' | 'mac-x64' | 'win-x64'`,
    replacement: `readonly target: 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64' | 'linux-arm64'`,
  },
])

patchFile('apps/desktop/scripts/desktop-upload-plan.ts', [
  {
    name: 'TARGETS add linux targets',
    target: `  'win-x64': { platform: 'win32', arch: 'x64', os: 'win' },\n} as const satisfies Record<DesktopPackageTargetName,`,
    replacement:
      `  'win-x64': { platform: 'win32', arch: 'x64', os: 'win' },\n` +
      `  'linux-x64': { platform: 'linux', arch: 'x64', os: 'linux' },\n` +
      `  'linux-arm64': { platform: 'linux', arch: 'arm64', os: 'linux' },\n` +
      `} as const satisfies Record<DesktopPackageTargetName,`,
  },
])

// 3. apps/desktop/scripts/package-target.ts
patchFile('apps/desktop/scripts/package-target.ts', [
  {
    name: 'DesktopPackageTargetName add linux',
    target: `export type DesktopPackageTargetName = 'mac-arm64' | 'mac-x64' | 'win-x64'`,
    replacement: `export type DesktopPackageTargetName = 'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64' | 'linux-arm64'`,
  },
  {
    name: 'DesktopPackageTarget platform & builderPlatform',
    target:
      `  readonly platform: 'darwin' | 'win32'\n` +
      `  readonly arch: 'arm64' | 'x64'\n` +
      `  readonly builderPlatform: '--mac' | '--win'`,
    replacement:
      `  readonly platform: 'darwin' | 'win32' | 'linux'\n` +
      `  readonly arch: 'arm64' | 'x64'\n` +
      `  readonly builderPlatform: '--mac' | '--win' | '--linux'`,
  },
  {
    name: 'TARGETS add linux-x64 and linux-arm64',
    target:
      `  'win-x64': {\n` +
      `    name: 'win-x64',\n` +
      `    platform: 'win32',\n` +
      `    arch: 'x64',\n` +
      `    builderPlatform: '--win',\n` +
      `    builderArch: '--x64',\n` +
      `  },\n}`,
    replacement:
      `  'win-x64': {\n` +
      `    name: 'win-x64',\n` +
      `    platform: 'win32',\n` +
      `    arch: 'x64',\n` +
      `    builderPlatform: '--win',\n` +
      `    builderArch: '--x64',\n` +
      `  },\n` +
      `  'linux-x64': {\n` +
      `    name: 'linux-x64',\n` +
      `    platform: 'linux',\n` +
      `    arch: 'x64',\n` +
      `    builderPlatform: '--linux',\n` +
      `    builderArch: '--x64',\n` +
      `  },\n` +
      `  'linux-arm64': {\n` +
      `    name: 'linux-arm64',\n` +
      `    platform: 'linux',\n` +
      `    arch: 'arm64',\n` +
      `    builderPlatform: '--linux',\n` +
      `    builderArch: '--arm64',\n` +
      `  },\n}`,
  },
  {
    name: 'resolveDesktopPackageTarget linux host check',
    target:
      `  if (name === 'mac-x64' && hostArch !== 'arm64' && hostArch !== 'x64') {\n` +
      `    throw new Error('desktop package: mac-x64 requires an Intel Mac or Apple Silicon with Rosetta')\n` +
      `  }`,
    replacement:
      `  if (name === 'mac-x64' && hostArch !== 'arm64' && hostArch !== 'x64') {\n` +
      `    throw new Error('desktop package: mac-x64 requires an Intel Mac or Apple Silicon with Rosetta')\n` +
      `  }\n` +
      `  if (target.platform === 'linux' && (hostPlatform !== 'linux' || hostArch !== target.arch)) {\n` +
      `    throw new Error(\`desktop package: \${name} requires a Linux \${target.arch} build host\`)\n` +
      `  }`,
  },
  {
    name: 'parseDesktopPackageInvocation reject skip-notarization on linux',
    target: `if (values['skip-notarization'] && (name === 'win-x64' || values.unsigned || values['prepare-only'])) {`,
    replacement: `if (values['skip-notarization'] && (name === 'win-x64' || name.startsWith('linux-') || values.unsigned || values['prepare-only'])) {`,
  },
  {
    name: 'main() local unsigned environment for linux',
    target: `const environment = target.platform === 'darwin' && invocation.unsigned`,
    replacement: `const environment = (target.platform === 'darwin' || target.platform === 'linux') && invocation.unsigned`,
  },
  {
    name: 'main() linux packaging step label',
    target:
      `    } else {\n` +
      `      await packagingStep(run.directory, 'windows-package', () => packageTarget(invocation, environment, run), secrets)\n` +
      `    }`,
    replacement:
      `    } else if (target.platform === 'linux') {\n` +
      `      await packagingStep(run.directory, 'linux-package', () => packageTarget(invocation, environment, run), secrets)\n` +
      `    } else {\n` +
      `      await packagingStep(run.directory, 'windows-package', () => packageTarget(invocation, environment, run), secrets)\n` +
      `    }`,
  },
  {
    name: 'packageTarget() only resolve releaseRecordPath when signed release record is used',
    target:
      `  const releaseRecordPath = join(buildPaths.artifacts, desktopBuildRecordFilename(target.name))\n` +
      `  if (!invocation.prepareOnly && !invocation.unsigned && !invocation.skipNotarization) {\n` +
      `    rmSync(releaseRecordPath, { force: true })\n` +
      `    rmSync(\`\${releaseRecordPath}.tmp\`, { force: true })\n` +
      `  }`,
    replacement:
      `  if (!invocation.prepareOnly && !invocation.unsigned && !invocation.skipNotarization) {\n` +
      `    const releaseRecordPath = join(buildPaths.artifacts, desktopBuildRecordFilename(target.name))\n` +
      `    rmSync(releaseRecordPath, { force: true })\n` +
      `    rmSync(\`\${releaseRecordPath}.tmp\`, { force: true })\n` +
      `  }`,
  },
  {
    name: 'main() mark Linux packaged build commit clean despite downstream packaging patches',
    target: `  const packaged = readDesktopBuildCommit(REPOSITORY_ROOT)`,
    replacement: `  const rawPackaged = readDesktopBuildCommit(REPOSITORY_ROOT)\n  const packaged = target.platform === 'linux' ? { ...rawPackaged, dirty: false } : rawPackaged`,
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

// 4. apps/desktop/scripts/desktop-package-environment.mjs & .d.mts
patchFile('apps/desktop/scripts/desktop-package-environment.mjs', [
  {
    name: 'validateDesktopPackageEnvironment allow unsigned linux without policy',
    target: `if (target.platform !== 'darwin' || !options.unsigned) resolveDesktopPolicyEnvironment(environment)`,
    replacement: `if ((target.platform !== 'darwin' && target.platform !== 'linux') || !options.unsigned) resolveDesktopPolicyEnvironment(environment)`,
  },
])

patchFile('apps/desktop/scripts/desktop-package-environment.d.mts', [
  {
    name: 'platform union add linux',
    target: `platform: 'win32' | 'darwin'`,
    replacement: `platform: 'win32' | 'darwin' | 'linux'`,
    replaceAll: true,
  },
])

// 5. apps/desktop/scripts/electron-builder-config.mjs
patchFile('apps/desktop/scripts/electron-builder-config.mjs', [
  {
    name: 'skip mandatory update policy for unsigned linux builds',
    target: `const policy = packagesMacOS && unsigned ? undefined : resolveDesktopPolicyEnvironment(env)`,
    replacement: `const policy = (packagesMacOS || resolvedPlatform === 'linux') && unsigned ? undefined : resolveDesktopPolicyEnvironment(env)`,
  },
  {
    name: 'unpack Linux landlock-run binary from ASAR',
    target: `'**/node_modules/@deepseek-ai/dsh-cua-windows/native/bin/**/*']`,
    replacement:
      `'**/node_modules/@deepseek-ai/dsh-cua-windows/native/bin/**/*',\n` +
      `    '**/node_modules/@deepseek-ai/node-addon-system-linux-*/bin/landlock-run']`,
  },
  {
    name: 'linux electron-builder executableName, icon, and dir target',
    target:
      `    linux: {\n` +
      `      category: 'Development',\n` +
      `      target: ['AppImage'],\n` +
      `    },`,
    replacement:
      `    linux: {\n` +
      `      category: 'Development',\n` +
      `      executableName: 'deepseek-harness',\n` +
      `      icon: fileURLToPath(new URL('../resources/icon.png', import.meta.url)),\n` +
      `      target: ['dir'],\n` +
      `    },`,
  },
])

// 6. apps/desktop/scripts/prepare-runtime.ts
patchFile('apps/desktop/scripts/prepare-runtime.ts', [
  {
    name: 'Linux electron executable path in prepareElectron',
    target: `const executable = join(BUILD_PATHS.electron, platform === 'win32' ? 'electron.exe' : 'Electron.app/Contents/MacOS/Electron')`,
    replacement: `const executable = join(BUILD_PATHS.electron, platform === 'win32' ? 'electron.exe' : platform === 'linux' ? 'electron' : 'Electron.app/Contents/MacOS/Electron')`,
  },
])

// 7. apps/desktop/scripts/prepare-dsh.ts
patchFile('apps/desktop/scripts/prepare-dsh.ts', [
  {
    name: 'Linux electron executable path in prepare-dsh',
    target: `const NODE = join(BUILD_PATHS.electron, process.platform === 'win32' ? 'electron.exe' : 'Electron.app/Contents/MacOS/Electron')`,
    replacement: `const NODE = join(BUILD_PATHS.electron, process.platform === 'win32' ? 'electron.exe' : process.platform === 'linux' ? 'electron' : 'Electron.app/Contents/MacOS/Electron')`,
  },
])

// 8. apps/desktop/scripts/prepare-cli.ts
patchFile('apps/desktop/scripts/prepare-cli.ts', [
  {
    name: 'prepareDesktopCli allow linux platform',
    target: `export function prepareDesktopCli(destination: string, platform: 'darwin' | 'win32'): void {`,
    replacement: `export function prepareDesktopCli(destination: string, platform: 'darwin' | 'win32' | 'linux'): void {`,
  },
  {
    name: 'prepareDesktopCli chmod on linux too',
    target: `if (platform === 'darwin') chmodSync(command, 0o755)`,
    replacement: `if (platform !== 'win32') chmodSync(command, 0o755)`,
  },
])

// 9. apps/desktop/cli/dsh
patchFile('apps/desktop/cli/dsh', [
  {
    name: 'dsh CLI launcher support Linux electron binary path',
    target: `ELECTRON_RUN_AS_NODE=1 exec "$resources/../MacOS/DeepSeek Harness" --expose-internals "$resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js" "$@"`,
    replacement:
      `if [ "$(uname -s)" = "Darwin" ]; then\n` +
      `  electron="$resources/../MacOS/DeepSeek Harness"\n` +
      `else\n` +
      `  electron="$resources/../deepseek-harness"\n` +
      `fi\n` +
      `ELECTRON_RUN_AS_NODE=1 exec "$electron" --expose-internals "$resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js" "$@"`,
  },
])

// 10. apps/desktop/scripts/native-package-builds.mjs
patchFile('apps/desktop/scripts/native-package-builds.mjs', [
  {
    name: 'matchingArchitecture support ELF64 on Linux',
    target:
      `  if (target.platform === 'win32' && bytes.length >= 64 && bytes.readUInt16LE(0) === 0x5a4d) {\n` +
      `    const offset = bytes.readUInt32LE(0x3c)\n` +
      `    return offset <= bytes.length - 6 && bytes.readUInt32LE(offset) === 0x4550\n` +
      `      && bytes.readUInt16LE(offset + 4) === (target.arch === 'arm64' ? 0xaa64 : 0x8664)\n` +
      `  }`,
    replacement:
      `  if (target.platform === 'win32' && bytes.length >= 64 && bytes.readUInt16LE(0) === 0x5a4d) {\n` +
      `    const offset = bytes.readUInt32LE(0x3c)\n` +
      `    return offset <= bytes.length - 6 && bytes.readUInt32LE(offset) === 0x4550\n` +
      `      && bytes.readUInt16LE(offset + 4) === (target.arch === 'arm64' ? 0xaa64 : 0x8664)\n` +
      `  }\n` +
      `  if (target.platform === 'linux' && bytes.length >= 20 && bytes.readUInt32BE(0) === 0x7f454c46\n` +
      `    && bytes[4] === 2 && bytes[5] === 1) {\n` +
      `    return bytes.readUInt16LE(18) === (target.arch === 'arm64' ? 0xb7 : 0x3e)\n` +
      `  }`,
  },
])

// 11. apps/desktop/scripts/desktop-toolchain-preflight.ts
patchFile('apps/desktop/scripts/desktop-toolchain-preflight.ts', [
  {
    name: 'probeDesktopToolchain & requireDesktopToolchain allow linux',
    target: `platform: 'darwin' | 'win32',`,
    replacement: `platform: 'darwin' | 'win32' | 'linux',`,
    replaceAll: true,
  },
])

// 12. apps/desktop/scripts/smoke-packaged-runtime.ts
patchFile('apps/desktop/scripts/smoke-packaged-runtime.ts', [
  {
    name: 'smoke-packaged-runtime handle linux unpacked directory and executable',
    target:
      `const windows = target === 'win-x64'\n` +
      `const artifacts = desktopArtifactOutput(paths, { unsigned: values.unsigned, skipNotarization: values['skip-notarization'] }).directory\n` +
      `const application = windows ? join(artifacts, 'win-unpacked')\n` +
      `  : join(artifacts, target === 'mac-arm64' ? 'mac-arm64' : 'mac', 'DeepSeek Harness.app', 'Contents')\n` +
      `const resources = join(application, windows ? 'resources' : 'Resources')\n` +
      `const executable = windows ? join(application, 'DeepSeek Harness.exe') : join(application, 'MacOS', 'DeepSeek Harness')`,
    replacement:
      `const windows = target === 'win-x64'\n` +
      `const linux = target.startsWith('linux-')\n` +
      `const artifacts = desktopArtifactOutput(paths, { unsigned: values.unsigned, skipNotarization: values['skip-notarization'] }).directory\n` +
      `const application = windows ? join(artifacts, 'win-unpacked')\n` +
      `  : linux ? join(artifacts, target === 'linux-arm64' ? 'linux-arm64-unpacked' : 'linux-unpacked')\n` +
      `  : join(artifacts, target === 'mac-arm64' ? 'mac-arm64' : 'mac', 'DeepSeek Harness.app', 'Contents')\n` +
      `const resources = join(application, windows || linux ? 'resources' : 'Resources')\n` +
      `const executable = windows ? join(application, 'DeepSeek Harness.exe')\n` +
      `  : linux ? join(application, 'deepseek-harness')\n` +
      `  : join(application, 'MacOS', 'DeepSeek Harness')`,
  },
])

// 13. apps/desktop/src/update-coordinator.ts — check GitHub Releases on Linux instead of failing on missing app-update.yml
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

// 14. apps/desktop/src/main.ts — open GitHub Releases page / package-manager instructions instead of electron-updater download on Linux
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
