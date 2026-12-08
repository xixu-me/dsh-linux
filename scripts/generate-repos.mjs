#!/usr/bin/env node
/**
 * Sign RPM packages & repository metadata with GPG (mandatory), compute SHA256SUMS.txt,
 * generate APT flat repo metadata, Arch pacman DBs, RPM repodata (for GitHub Pages),
 * and AUR PKGBUILD/SRCINFO.
 *
 * Usage:
 *   node scripts/generate-repos.mjs \
 *     --assets-dir <dir> \
 *     --pages-dir <dir> \
 *     --repo <owner/name> \
 *     --tag <release-tag> \
 *     --version <semver> \
 *     --release <pkgrel> \
 *     --gpg-key-id <fingerprint> \
 *     [--skip-rpm-sign]
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

const { values } = parseArgs({
  options: {
    'assets-dir': { type: 'string' },
    'pages-dir': { type: 'string' },
    repo: { type: 'string' },
    tag: { type: 'string' },
    version: { type: 'string' },
    release: { type: 'string', default: '1' },
    'gpg-key-id': { type: 'string', default: '' },
    'skip-rpm-sign': { type: 'boolean', default: false },
  },
})

for (const req of ['assets-dir', 'pages-dir', 'repo', 'tag', 'version']) {
  if (!values[req]) {
    console.error(`Missing required argument --${req}`)
    process.exit(1)
  }
}

const gpgKeyId = values['gpg-key-id'].trim()
if (!gpgKeyId) {
  throw new Error(
    'Refusing to publish unsigned repositories: --gpg-key-id is mandatory. ' +
    'Configure GPG_PRIVATE_KEY (and optional GPG_PASSPHRASE) repository secrets.',
  )
}

const repoRoot = resolve(import.meta.dirname, '..')
const toolchainLock = JSON.parse(readFileSync(join(repoRoot, 'toolchain.lock.json'), 'utf8'))
const archDockerImage = toolchainLock.dockerImages?.archlinux
if (!archDockerImage) {
  throw new Error('Missing dockerImages.archlinux in toolchain.lock.json')
}

const assetsDir = resolve(values['assets-dir'])
const pagesDir = resolve(values['pages-dir'])
const repo = values.repo
const [owner, repoName] = repo.split('/')
const tag = values.tag
const version = values.version
const pkgrel = values.release
const pagesUrl = `https://${owner}.github.io/${repoName}`
const releaseDownloadBase = `https://github.com/${repo}/releases/download/${tag}`
const latestDownloadBase = `https://github.com/${repo}/releases/latest/download`

mkdirSync(pagesDir, { recursive: true })

// Hold optional GPG passphrase in a mode-0600 temp file so it never appears on process argv
const secretDir = mkdtempSync(join(tmpdir(), 'dsh-gpg-pass-'))
chmodSync(secretDir, 0o700)
const passphraseFile = join(secretDir, 'passphrase')
const hasPassphrase = Boolean(process.env.GPG_PASSPHRASE)
if (hasPassphrase) {
  writeFileSync(passphraseFile, process.env.GPG_PASSPHRASE, { mode: 0o600 })
}
process.on('exit', () => rmSync(secretDir, { recursive: true, force: true }))

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function gpgCommonArgs() {
  return [
    '--batch', '--yes', '--pinentry-mode', 'loopback',
    ...(hasPassphrase ? ['--passphrase-file', passphraseFile] : []),
    '--local-user', gpgKeyId,
  ]
}

function gpgSignDetached(filePath, outPath, armor = true) {
  execFileSync(
    'gpg',
    [
      ...gpgCommonArgs(),
      ...(armor ? ['--armor'] : []),
      '--detach-sign',
      '--output', outPath,
      filePath,
    ],
    { stdio: 'inherit' },
  )
}

function gpgClearsign(filePath, outPath) {
  execFileSync(
    'gpg',
    [
      ...gpgCommonArgs(),
      '--clearsign',
      '--output', outPath,
      filePath,
    ],
    { stdio: 'inherit' },
  )
}

function signRpmPackage(rpmPath) {
  const gpgSignCmd = [
    '%{__gpg} gpg --batch --yes --no-armor --pinentry-mode loopback',
    ...(hasPassphrase ? [`--passphrase-file ${passphraseFile}`] : []),
    '-u %{_gpg_name} -sbo %{__signature_filename} --digest-algo sha256 %{__plaintext_filename}',
  ].join(' ')

  execFileSync(
    'rpmsign',
    [
      '--define', `_gpg_name ${gpgKeyId}`,
      '--define', '__gpg /usr/bin/gpg',
      '--define', `__gpg_sign_cmd ${gpgSignCmd}`,
      '--addsign',
      rpmPath,
    ],
    { stdio: 'inherit' },
  )
}

// ---------------------------------------------------------------------------
// 1. Export GPG public key
// ---------------------------------------------------------------------------
console.log(`Exporting GPG public key ${gpgKeyId}...`)
const armoredKey = execFileSync('gpg', ['--batch', '--yes', '--armor', '--export', gpgKeyId])
const binaryKey = execFileSync('gpg', ['--batch', '--yes', '--export', gpgKeyId])
writeFileSync(join(pagesDir, 'gpg.asc'), armoredKey)
writeFileSync(join(assetsDir, 'gpg.asc'), armoredKey)
writeFileSync(join(assetsDir, 'dsh-linux.gpg'), binaryKey)

// ---------------------------------------------------------------------------
// 2. Sign RPM packages BEFORE computing SHA256SUMS and repodata
// ---------------------------------------------------------------------------
const rpmArchMap = [
  { rpmArch: 'x86_64', fileArch: 'x64' },
  { rpmArch: 'aarch64', fileArch: 'arm64' },
]

if (!values['skip-rpm-sign']) {
  const rpmVerifyDb = mkdtempSync(join(tmpdir(), 'dsh-rpmdb-'))
  try {
    execFileSync('rpm', ['--dbpath', rpmVerifyDb, '--import', join(assetsDir, 'gpg.asc')], { stdio: 'inherit' })
    for (const { rpmArch, fileArch } of rpmArchMap) {
      const rpmFile = `deepseek-harness-${version}-linux-${fileArch}.rpm`
      const rpmSrc = join(assetsDir, rpmFile)
      if (!existsSync(rpmSrc)) {
        throw new Error(`Missing RPM for ${rpmArch}: ${rpmSrc}`)
      }
      console.log(`Signing RPM ${rpmFile} with GPG key ${gpgKeyId}...`)
      signRpmPackage(rpmSrc)
      const checkOut = execFileSync('rpm', ['--dbpath', rpmVerifyDb, '--checksig', rpmSrc], { encoding: 'utf8' })
      console.log(`Verified RPM signature: ${checkOut.trim()}`)
      if (!checkOut.includes('digests signatures OK')) {
        throw new Error(`RPM signature verification failed for ${rpmFile}: ${checkOut}`)
      }
    }
  } finally {
    rmSync(rpmVerifyDb, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// 3. Compute SHA256SUMS.txt & GPG-sign it
// ---------------------------------------------------------------------------
const checksumExtensions = ['.deb', '.rpm', '.pkg.tar.zst', '.tar.gz', '.AppImage', '.flatpak', '.spdx.json']
const packageFiles = readdirSync(assetsDir)
  .filter(name => checksumExtensions.some(ext => name.endsWith(ext)))
  .sort()

if (packageFiles.length === 0) {
  throw new Error(`No package artifacts found in ${assetsDir}`)
}

const checksums = new Map()
const checksumLines = []
for (const file of packageFiles) {
  const digest = sha256File(join(assetsDir, file))
  checksums.set(file, digest)
  checksumLines.push(`${digest}  ${file}`)
}
const sha256Path = join(assetsDir, 'SHA256SUMS.txt')
writeFileSync(sha256Path, `${checksumLines.join('\n')}\n`, 'utf8')
gpgSignDetached(sha256Path, `${sha256Path}.asc`, true)
console.log(`Generated & signed SHA256SUMS.txt for ${packageFiles.length} artifacts.`)

// ---------------------------------------------------------------------------
// 4. Generate signed APT flat repository metadata (served from GitHub Releases)
// ---------------------------------------------------------------------------
console.log('Generating signed APT flat repository metadata...')
const rawPackages = execFileSync('dpkg-scanpackages', ['--multiversion', '.'], {
  cwd: assetsDir,
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
})
const normalizedPackages = rawPackages.replaceAll(/^Filename: \.\//gmu, 'Filename: ')
writeFileSync(join(assetsDir, 'Packages'), normalizedPackages, 'utf8')
writeFileSync(join(assetsDir, 'Packages.gz'), gzipSync(Buffer.from(normalizedPackages, 'utf8'), { level: 9 }))

const releaseMetadata = execFileSync(
  'apt-ftparchive',
  [
    '-o', 'APT::FTPArchive::Release::Origin=dsh-linux',
    '-o', 'APT::FTPArchive::Release::Label=DeepSeek Harness Linux',
    '-o', 'APT::FTPArchive::Release::Suite=stable',
    '-o', 'APT::FTPArchive::Release::Codename=dsh-linux',
    '-o', 'APT::FTPArchive::Release::Architectures=amd64 arm64',
    '-o', 'APT::FTPArchive::Release::Description=Unofficial Linux APT repository for DeepSeek Harness Desktop',
    'release',
    '.',
  ],
  { cwd: assetsDir, encoding: 'utf8' },
)
const filteredReleaseLines = releaseMetadata.split('\n').filter(line => {
  if (!line.startsWith(' ')) return true
  const filename = line.trim().split(/\s+/u).at(-1)
  return filename === 'Packages' || filename === 'Packages.gz'
})
const releasePath = join(assetsDir, 'Release')
writeFileSync(releasePath, `${filteredReleaseLines.join('\n').trimEnd()}\n`, 'utf8')

gpgSignDetached(releasePath, join(assetsDir, 'Release.gpg'), true)
gpgClearsign(releasePath, join(assetsDir, 'InRelease'))

const aptSources = [
  'Types: deb',
  `URIs: ${latestDownloadBase}`,
  'Suites: ./',
  'Signed-By: /usr/share/keyrings/dsh-linux.gpg',
  '',
].join('\n')
writeFileSync(join(pagesDir, 'dsh-linux.sources'), aptSources, 'utf8')

// ---------------------------------------------------------------------------
// 5. Generate signed RPM repodata for GitHub Pages (xml:base -> GitHub Releases)
// ---------------------------------------------------------------------------
console.log('Generating signed RPM repodata for GitHub Pages...')
for (const { rpmArch, fileArch } of rpmArchMap) {
  const rpmFile = `deepseek-harness-${version}-linux-${fileArch}.rpm`
  const rpmSrc = join(assetsDir, rpmFile)
  if (!existsSync(rpmSrc)) {
    throw new Error(`Missing RPM for ${rpmArch}: ${rpmSrc}`)
  }
  const stage = mkdtempSync(join(tmpdir(), `dsh-rpm-${rpmArch}-`))
  try {
    copyFileSync(rpmSrc, join(stage, rpmFile))
    execFileSync(
      'createrepo_c',
      ['--no-database', '--baseurl', releaseDownloadBase, '.'],
      { cwd: stage, stdio: 'inherit' },
    )
    const destRepodata = join(pagesDir, 'rpm', rpmArch, 'repodata')
    mkdirSync(destRepodata, { recursive: true })
    cpSync(join(stage, 'repodata'), destRepodata, { recursive: true })
    gpgSignDetached(join(destRepodata, 'repomd.xml'), join(destRepodata, 'repomd.xml.asc'), true)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

const rpmRepoFile = [
  '[dsh-linux]',
  'name=DeepSeek Harness Linux (Unofficial)',
  `baseurl=${pagesUrl}/rpm/$basearch`,
  'enabled=1',
  'gpgcheck=1',
  'repo_gpgcheck=1',
  `gpgkey=${pagesUrl}/gpg.asc`,
  '',
].join('\n')
writeFileSync(join(pagesDir, 'dsh-linux.repo'), rpmRepoFile, 'utf8')

// ---------------------------------------------------------------------------
// 6. Generate signed Arch Linux pacman repository DBs (served from GitHub Releases)
// ---------------------------------------------------------------------------
console.log('Generating signed Arch Linux pacman repository databases...')
const archMap = [
  { pacmanArch: 'x86_64', fileArch: 'x64' },
  { pacmanArch: 'aarch64', fileArch: 'arm64' },
]

for (const { pacmanArch, fileArch } of archMap) {
  const pkgFile = `deepseek-harness-${version}-linux-${fileArch}.pkg.tar.zst`
  const pkgSrc = join(assetsDir, pkgFile)
  if (!existsSync(pkgSrc)) {
    throw new Error(`Missing Arch package for ${pacmanArch}: ${pkgSrc}`)
  }
  gpgSignDetached(pkgSrc, `${pkgSrc}.sig`, false)

  const stage = mkdtempSync(join(tmpdir(), `dsh-pacman-${pacmanArch}-`))
  try {
    copyFileSync(pkgSrc, join(stage, pkgFile))
    copyFileSync(`${pkgSrc}.sig`, join(stage, `${pkgFile}.sig`))
    const dbBase = `dsh-linux-${pacmanArch}`
    execFileSync(
      'docker',
      [
        'run', '--rm',
        '-v', `${stage}:/repo`,
        archDockerImage,
        'repo-add', `/repo/${dbBase}.db.tar.gz`, `/repo/${pkgFile}`,
      ],
      { stdio: 'inherit' },
    )

    for (const suffix of ['db.tar.gz', 'files.tar.gz']) {
      const srcFile = join(stage, `${dbBase}.${suffix}`)
      const shortName = suffix.replace('.tar.gz', '')
      copyFileSync(srcFile, join(assetsDir, `${dbBase}.${suffix}`))
      copyFileSync(srcFile, join(assetsDir, `${dbBase}.${shortName}`))
    }
    gpgSignDetached(join(assetsDir, `${dbBase}.db`), join(assetsDir, `${dbBase}.db.sig`), false)
    gpgSignDetached(join(assetsDir, `${dbBase}.db.tar.gz`), join(assetsDir, `${dbBase}.db.tar.gz.sig`), false)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------
// 7. Generate AUR PKGBUILD & SRCINFO (strict checksum validation, no SKIP)
// ---------------------------------------------------------------------------
console.log('Generating AUR PKGBUILD and SRCINFO...')
const aurPkgVer = version.replaceAll('-', '_')
const tarX64 = `deepseek-harness-${version}-linux-x64.tar.gz`
const tarArm64 = `deepseek-harness-${version}-linux-arm64.tar.gz`
const shaX64 = checksums.get(tarX64)
const shaArm64 = checksums.get(tarArm64)

if (!shaX64 || !shaArm64) {
  throw new Error(
    `Refusing to generate AUR PKGBUILD without verified SHA-256 checksums ` +
    `(missing ${!shaX64 ? tarX64 : ''}${!shaX64 && !shaArm64 ? ', ' : ''}${!shaArm64 ? tarArm64 : ''}).`,
  )
}

const pkgbuild = `# Maintainer: dsh-linux maintainers <https://github.com/${repo}>
pkgname=deepseek-harness-bin
pkgver=${aurPkgVer}
_upstream_ver=${version}
pkgrel=${pkgrel}
pkgdesc="DeepSeek Harness Desktop (Unofficial Linux Build)"
arch=('x86_64' 'aarch64')
url="https://github.com/deepseek-ai/deepseek-harness"
license=('MIT')
depends=(
  'gtk3'
  'libnotify'
  'nss'
  'libxss'
  'libxtst'
  'xdg-utils'
  'at-spi2-core'
  'util-linux-libs'
  'libsecret'
  'alsa-lib'
  'mesa'
)
optdepends=(
  'zenity: native folder picker dialog'
  'kdialog: native folder picker dialog for KDE'
)
provides=('deepseek-harness')
conflicts=('deepseek-harness')
options=('!strip')
source_x86_64=("${releaseDownloadBase}/${tarX64}")
source_aarch64=("${releaseDownloadBase}/${tarArm64}")
sha256sums_x86_64=('${shaX64}')
sha256sums_aarch64=('${shaArm64}')

package() {
  local _src_arch="x64"
  if [[ "$CARCH" == "aarch64" ]]; then
    _src_arch="arm64"
  fi
  local _src_dir="\${srcdir}/deepseek-harness-\${_upstream_ver}-linux-\${_src_arch}"

  install -dm755 "\${pkgdir}/opt/deepseek-harness"
  cp -a "\${_src_dir}/." "\${pkgdir}/opt/deepseek-harness/"
  rm -f "\${pkgdir}/opt/deepseek-harness/deepseek-harness.desktop" "\${pkgdir}/opt/deepseek-harness/icon.png"

  if [[ -f "\${pkgdir}/opt/deepseek-harness/chrome-sandbox" ]]; then
    chmod 4755 "\${pkgdir}/opt/deepseek-harness/chrome-sandbox"
  fi

  install -dm755 "\${pkgdir}/usr/bin"
  ln -sf /opt/deepseek-harness/deepseek-harness "\${pkgdir}/usr/bin/deepseek-harness"
  ln -sf /opt/deepseek-harness/resources/runtime/cli/bin/dsh "\${pkgdir}/usr/bin/deepseek-harness-cli"

  install -Dm644 "\${_src_dir}/deepseek-harness.desktop" "\${pkgdir}/usr/share/applications/deepseek-harness.desktop"
  sed -i 's|^Exec=deepseek-harness %U|Exec=/opt/deepseek-harness/deepseek-harness %U|' "\${pkgdir}/usr/share/applications/deepseek-harness.desktop"
  install -Dm644 "\${_src_dir}/icon.png" "\${pkgdir}/usr/share/icons/hicolor/512x512/apps/deepseek-harness.png"
}
`

const srcinfo = `pkgbase = deepseek-harness-bin
\tpkgdesc = DeepSeek Harness Desktop (Unofficial Linux Build)
\tpkgver = ${aurPkgVer}
\tpkgrel = ${pkgrel}
\turl = https://github.com/deepseek-ai/deepseek-harness
\tarch = x86_64
\tarch = aarch64
\tlicense = MIT
\tdepends = gtk3
\tdepends = libnotify
\tdepends = nss
\tdepends = libxss
\tdepends = libxtst
\tdepends = xdg-utils
\tdepends = at-spi2-core
\tdepends = util-linux-libs
\tdepends = libsecret
\tdepends = alsa-lib
\tdepends = mesa
\toptdepends = zenity: native folder picker dialog
\toptdepends = kdialog: native folder picker dialog for KDE
\tprovides = deepseek-harness
\tconflicts = deepseek-harness
\toptions = !strip
\tsource_x86_64 = ${releaseDownloadBase}/${tarX64}
\tsha256sums_x86_64 = ${shaX64}
\tsource_aarch64 = ${releaseDownloadBase}/${tarArm64}
\tsha256sums_aarch64 = ${shaArm64}

pkgname = deepseek-harness-bin
`

const aurDir = join(pagesDir, 'aur')
mkdirSync(aurDir, { recursive: true })
writeFileSync(join(aurDir, 'PKGBUILD'), pkgbuild, 'utf8')
// Avoid leading dot because actions/upload-pages-artifact excludes dotfiles.
writeFileSync(join(aurDir, 'SRCINFO'), srcinfo, 'utf8')
writeFileSync(join(pagesDir, '.nojekyll'), '', 'utf8')

console.log('Successfully generated signed APT, RPM, Arch, AUR, and GitHub Pages repository files.')
