#!/usr/bin/env node
/**
 * Package an electron-builder Linux unpacked directory into:
 *   - .deb          (Debian / Ubuntu, via nFPM)
 *   - .rpm          (Fedora / RHEL / openSUSE, via nFPM)
 *   - .pkg.tar.zst  (Arch Linux, via nFPM)
 *   - .tar.gz       (Portable deterministic tarball)
 *   - .AppImage     (Universal AppImage, via pinned appimagetool)
 *   - .flatpak      (Single-file Flatpak bundle, via flatpak-builder)
 *   - .spdx.json    (SPDX SBOM, via pinned syft)
 *
 * Usage:
 *   node scripts/package-linux.mjs \
 *     --upstream <upstream-dir> \
 *     --arch <x64|arm64> \
 *     --out <output-dir> \
 *     [--release <pkg-release-number>] \
 *     [--source-date-epoch <unix-timestamp>] \
 *     [--formats deb,rpm,archlinux,targz,appimage,flatpak,sbom]
 */

import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const ALL_FORMATS = ['deb', 'rpm', 'archlinux', 'targz', 'appimage', 'flatpak', 'sbom']

const { values } = parseArgs({
  options: {
    upstream: { type: 'string' },
    arch: { type: 'string' },
    out: { type: 'string' },
    release: { type: 'string', default: '1' },
    'source-date-epoch': { type: 'string', default: '' },
    formats: { type: 'string', default: ALL_FORMATS.join(',') },
  },
})

if (!values.upstream || !values.arch || !values.out) {
  console.error('Usage: node scripts/package-linux.mjs --upstream <dir> --arch <x64|arm64> --out <dir> [--release 1] [--source-date-epoch <ts>] [--formats ...]')
  process.exit(1)
}

if (values.arch !== 'x64' && values.arch !== 'arm64') {
  throw new Error(`Unsupported arch: ${values.arch} (expected x64 or arm64)`)
}

const requestedFormats = values.formats.split(',').map(s => s.trim()).filter(Boolean)
for (const fmt of requestedFormats) {
  if (!ALL_FORMATS.includes(fmt)) {
    throw new Error(`Unsupported format: ${fmt} (expected one of ${ALL_FORMATS.join(', ')})`)
  }
}

const repoRoot = resolve(import.meta.dirname, '..')
const upstreamRoot = resolve(values.upstream)
const outputDir = resolve(values.out)
const packagingDir = join(repoRoot, 'packaging')
const desktopDir = join(upstreamRoot, 'apps', 'desktop')

const desktopPkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
const version = desktopPkg.version
if (typeof version !== 'string' || !version) {
  throw new Error('Failed to read version from apps/desktop/package.json')
}

const sourceDateEpoch = values['source-date-epoch'].trim() || process.env.SOURCE_DATE_EPOCH?.trim() || ''
const releaseDate = sourceDateEpoch
  ? new Date(Number(sourceDateEpoch) * 1000).toISOString().slice(0, 10)
  : new Date().toISOString().slice(0, 10)

const targetName = `linux-${values.arch}`
const unpackedFolder = values.arch === 'arm64' ? 'linux-arm64-unpacked' : 'linux-unpacked'
const unpackedDir = join(desktopDir, '.desktop-build', 'targets', targetName, 'unsigned-artifacts', unpackedFolder)

if (!existsSync(join(unpackedDir, 'deepseek-harness'))) {
  throw new Error(`Expected unpacked Electron binary at ${join(unpackedDir, 'deepseek-harness')}`)
}

const rawIconPng = join(desktopDir, 'resources', 'icon.png')
const iconSvg = join(desktopDir, 'resources', 'icon.svg')
for (const icon of [rawIconPng, iconSvg]) {
  if (!existsSync(icon)) {
    throw new Error(`Missing icon file: ${icon}`)
  }
}

mkdirSync(outputDir, { recursive: true })

// Resize icon.png to exact 512x512 so hicolor/512x512 and Flatpak export validation pass
// (upstream resources/icon.png is 1104x1104).
const iconStagingDir = mkdtempSync(join(tmpdir(), 'dsh-icon-'))
const iconPng = join(iconStagingDir, 'icon-512.png')
try {
  execFileSync(
    'python3',
    [
      '-c',
      'import sys; from PIL import Image; img = Image.open(sys.argv[1]).convert("RGBA"); img.resize((512, 512), Image.Resampling.LANCZOS).save(sys.argv[2], "PNG")',
      rawIconPng,
      iconPng,
    ],
    { stdio: 'inherit' },
  )
} catch {
  copyFileSync(rawIconPng, iconPng)
}
process.on('exit', () => rmSync(iconStagingDir, { recursive: true, force: true }))

const nfpmArch = values.arch === 'arm64' ? 'arm64' : 'amd64'
const gnuArch = values.arch === 'arm64' ? 'aarch64' : 'x86_64'
const baseDesktop = readFileSync(join(packagingDir, 'deepseek-harness.desktop'), 'utf8')
const childEnv = sourceDateEpoch ? { ...process.env, SOURCE_DATE_EPOCH: sourceDateEpoch } : process.env

function renderTemplate(templatePath, vars) {
  let content = readFileSync(templatePath, 'utf8')
  for (const [key, val] of Object.entries(vars)) {
    content = content.replaceAll(`\${${key}}`, val)
  }
  const unresolved = content.match(/\$\{[A-Z0-9_]+\}/gu)
  if (unresolved) {
    throw new Error(`Unresolved placeholder(s) in ${templatePath}: ${unresolved.join(', ')}`)
  }
  return content
}

/** Fast hardlink-clone on Linux to avoid duplicating ~1 GB of unpacked files on disk. */
function cloneDirectory(src, dst) {
  mkdirSync(dst, { recursive: true })
  if (process.platform === 'linux') {
    execFileSync('cp', ['-al', `${src}/.`, dst], { stdio: 'inherit' })
  } else {
    cpSync(src, dst, { recursive: true })
  }
}

// 1. nFPM packages (.deb, .rpm, .pkg.tar.zst)
const nfpmFormats = requestedFormats.filter(f => ['deb', 'rpm', 'archlinux'].includes(f))
if (nfpmFormats.length > 0) {
  const renderedConfig = renderTemplate(join(packagingDir, 'nfpm.yaml'), {
    NFPM_ARCH: nfpmArch,
    NFPM_VERSION: version,
    NFPM_RELEASE: values.release,
    UNPACKED_DIR: unpackedDir,
    PACKAGING_DIR: packagingDir,
    ICON_PNG: iconPng,
    ICON_SVG: iconSvg,
  })

  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-nfpm-'))
  const renderedConfigPath = join(tempDir, 'nfpm.yaml')
  writeFileSync(renderedConfigPath, renderedConfig, 'utf8')

  const nfpmTargets = {
    deb: `deepseek-harness-${version}-linux-${values.arch}.deb`,
    rpm: `deepseek-harness-${version}-linux-${values.arch}.rpm`,
    archlinux: `deepseek-harness-${version}-linux-${values.arch}.pkg.tar.zst`,
  }

  try {
    for (const packager of nfpmFormats) {
      const targetPath = join(outputDir, nfpmTargets[packager])
      console.log(`Packaging ${packager} -> ${targetPath}`)
      execFileSync(
        'nfpm',
        ['pkg', '--config', renderedConfigPath, '--packager', packager, '--target', targetPath],
        { env: childEnv, stdio: 'inherit' },
      )
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

// 2. Portable deterministic .tar.gz
if (requestedFormats.includes('targz')) {
  const dirName = `deepseek-harness-${version}-linux-${values.arch}`
  const targetPath = join(outputDir, `${dirName}.tar.gz`)
  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-targz-'))
  try {
    const stageDir = join(tempDir, dirName)
    cloneDirectory(unpackedDir, stageDir)
    writeFileSync(
      join(stageDir, 'deepseek-harness.desktop'),
      baseDesktop.replace('Exec=/opt/deepseek-harness/deepseek-harness %U', 'Exec=deepseek-harness %U'),
      'utf8',
    )
    copyFileSync(iconPng, join(stageDir, 'icon.png'))
    console.log(`Packaging targz -> ${targetPath}`)
    const tarArgs = process.platform === 'linux'
      ? [
          '--sort=name',
          '--owner=0',
          '--group=0',
          '--numeric-owner',
          ...(sourceDateEpoch ? [`--mtime=@${sourceDateEpoch}`] : []),
          '-czf', targetPath,
          '-C', tempDir,
          dirName,
        ]
      : ['-czf', targetPath, '-C', tempDir, dirName]
    execFileSync('tar', tarArgs, { env: { ...childEnv, GZIP: '-n' }, stdio: 'inherit' })
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

// 3. Universal .AppImage
if (requestedFormats.includes('appimage')) {
  const targetPath = join(outputDir, `deepseek-harness-${version}-linux-${values.arch}.AppImage`)
  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-appimage-'))
  try {
    const appDir = join(tempDir, 'DeepSeekHarness.AppDir')
    const appLibDir = join(appDir, 'usr', 'lib', 'deepseek-harness')
    cloneDirectory(unpackedDir, appLibDir)

    copyFileSync(join(packagingDir, 'appimage', 'AppRun'), join(appDir, 'AppRun'))
    chmodSync(join(appDir, 'AppRun'), 0o755)

    const appImageDesktop = baseDesktop.replace(
      'Exec=/opt/deepseek-harness/deepseek-harness %U',
      'Exec=deepseek-harness %U',
    )
    writeFileSync(join(appDir, 'deepseek-harness.desktop'), appImageDesktop, 'utf8')
    copyFileSync(iconPng, join(appDir, 'deepseek-harness.png'))
    copyFileSync(iconPng, join(appDir, '.DirIcon'))

    const iconDir = join(appDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps')
    mkdirSync(iconDir, { recursive: true })
    copyFileSync(iconPng, join(iconDir, 'deepseek-harness.png'))

    const metaDir = join(appDir, 'usr', 'share', 'metainfo')
    mkdirSync(metaDir, { recursive: true })
    writeFileSync(
      join(metaDir, 'com.deepseek.harness.appdata.xml'),
      renderTemplate(join(packagingDir, 'flatpak', 'com.deepseek.harness.metainfo.xml'), {
        APP_VERSION: version,
        RELEASE_DATE: releaseDate,
      }),
      'utf8',
    )

    console.log(`Packaging appimage -> ${targetPath}`)
    execFileSync(
      'appimagetool',
      ['--appimage-extract-and-run', '--no-appstream', appDir, targetPath],
      {
        env: { ...childEnv, ARCH: gnuArch, VERSION: version },
        stdio: 'inherit',
      },
    )
    chmodSync(targetPath, 0o755)
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

// 4. Single-file .flatpak bundle
if (requestedFormats.includes('flatpak')) {
  const targetPath = join(outputDir, `deepseek-harness-${version}-linux-${values.arch}.flatpak`)
  const tempDir = mkdtempSync(join(tmpdir(), 'dsh-flatpak-'))
  try {
    const stagingDir = join(tempDir, 'staging')
    const buildDir = join(tempDir, 'build')
    const repoDir = join(tempDir, 'repo')
    mkdirSync(stagingDir, { recursive: true })

    copyFileSync(
      join(packagingDir, 'flatpak', 'deepseek-harness-flatpak.sh'),
      join(stagingDir, 'deepseek-harness-flatpak.sh'),
    )
    chmodSync(join(stagingDir, 'deepseek-harness-flatpak.sh'), 0o755)

    const flatpakDesktop = baseDesktop
      .replace('Exec=/opt/deepseek-harness/deepseek-harness %U', 'Exec=deepseek-harness %U')
      .replace('Icon=deepseek-harness', 'Icon=com.deepseek.harness')
    writeFileSync(join(stagingDir, 'com.deepseek.harness.desktop'), flatpakDesktop, 'utf8')

    writeFileSync(
      join(stagingDir, 'com.deepseek.harness.metainfo.xml'),
      renderTemplate(join(packagingDir, 'flatpak', 'com.deepseek.harness.metainfo.xml'), {
        APP_VERSION: version,
        RELEASE_DATE: releaseDate,
      }),
      'utf8',
    )

    const manifestPath = join(stagingDir, 'com.deepseek.harness.yml')
    writeFileSync(
      manifestPath,
      renderTemplate(join(packagingDir, 'flatpak', 'com.deepseek.harness.yml'), {
        UNPACKED_DIR: unpackedDir,
        FLATPAK_STAGING_DIR: stagingDir,
        ICON_PNG: iconPng,
        ICON_SVG: iconSvg,
      }),
      'utf8',
    )

    console.log(`Packaging flatpak -> ${targetPath}`)
    execFileSync(
      'flatpak-builder',
      [
        '--user',
        '--force-clean',
        '--disable-rofiles-fuse',
        `--arch=${gnuArch}`,
        `--repo=${repoDir}`,
        buildDir,
        manifestPath,
      ],
      { env: childEnv, stdio: 'inherit' },
    )
    execFileSync(
      'flatpak',
      [
        'build-bundle',
        `--arch=${gnuArch}`,
        repoDir,
        targetPath,
        'com.deepseek.harness',
        'master',
      ],
      { env: childEnv, stdio: 'inherit' },
    )
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

// 5. SPDX SBOM via syft
if (requestedFormats.includes('sbom')) {
  const targetPath = join(outputDir, `deepseek-harness-${version}-linux-${values.arch}.spdx.json`)
  console.log(`Generating SPDX SBOM -> ${targetPath}`)
  execFileSync(
    'syft',
    ['scan', `dir:${unpackedDir}`, '-o', `spdx-json=${targetPath}`],
    { env: childEnv, stdio: 'inherit' },
  )
}

console.log(`Successfully built formats [${requestedFormats.join(', ')}] for ${targetName} (${version}).`)
