#!/usr/bin/env node
/**
 * Download and install a pinned external build tool from toolchain.lock.json,
 * verifying its exact SHA-256 digest before extracting or executing.
 *
 * Usage:
 *   node scripts/fetch-tool.mjs <tool-name> <x64|arm64> <dest-bin-dir>
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const [toolName, arch, destDir] = process.argv.slice(2)
if (!toolName || !arch || !destDir) {
  console.error('Usage: node scripts/fetch-tool.mjs <tool-name> <x64|arm64> <dest-bin-dir>')
  process.exit(1)
}

const repoRoot = resolve(import.meta.dirname, '..')
const lock = JSON.parse(readFileSync(join(repoRoot, 'toolchain.lock.json'), 'utf8'))
const tool = lock.tools?.[toolName]
if (!tool) {
  throw new Error(`Unknown tool "${toolName}" in toolchain.lock.json`)
}
const target = tool.targets?.[arch]
if (!target) {
  throw new Error(`No "${arch}" entry for tool "${toolName}" in toolchain.lock.json`)
}

console.log(`Downloading ${toolName} v${tool.version} (${arch}) from ${target.url}...`)
const response = await fetch(target.url)
if (!response.ok) {
  throw new Error(`Failed to download ${target.url}: HTTP ${response.status}`)
}
const bytes = Buffer.from(await response.arrayBuffer())
const actualSha256 = createHash('sha256').update(bytes).digest('hex')
if (actualSha256 !== target.sha256) {
  throw new Error(
    `SHA-256 mismatch for ${toolName} v${tool.version} (${arch})!\n` +
    `  expected: ${target.sha256}\n` +
    `  actual:   ${actualSha256}`,
  )
}
console.log(`Verified SHA-256 for ${toolName} v${tool.version}: ${actualSha256}`)

mkdirSync(destDir, { recursive: true })
const destBin = join(destDir, tool.binary)
const workDir = mkdtempSync(join(tmpdir(), `dsh-tool-${toolName}-`))
try {
  if (tool.archive === 'raw') {
    writeFileSync(destBin, bytes)
  } else if (tool.archive === 'tar.gz') {
    const archivePath = join(workDir, `${toolName}.tar.gz`)
    writeFileSync(archivePath, bytes)
    execFileSync('tar', ['-xzf', archivePath, '-C', workDir, tool.binary], { stdio: 'inherit' })
    copyFileSync(join(workDir, tool.binary), destBin)
  } else {
    throw new Error(`Unsupported archive type "${tool.archive}" for ${toolName}`)
  }
  chmodSync(destBin, 0o755)
  console.log(`Installed ${toolName} -> ${destBin}`)
} finally {
  rmSync(workDir, { recursive: true, force: true })
}
