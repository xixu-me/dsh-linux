# Security Policy

## Release Signing & Verification

All official `dsh-linux` packages and distro repositories are cryptographically signed and verifiable through three independent layers:

1. **GPG Release Signing Key (APT, RPM, Pacman & Checksums)**
   - **Key Type**: RSA-4096
   - **Fingerprint**: `7D16 218B BADD 2069 DC81  ABE8 1FA9 C9A4 5A23 9368` (`7D16218BBADD2069DC81ABE81FA9C9A45A239368`)
   - **Public Key URL**: `https://xixu-me.github.io/dsh-linux/gpg.asc`
   - **Signed Artifacts**:
     - APT: `InRelease` and `Release.gpg` (enforced via `Signed-By: /usr/share/keyrings/dsh-linux.gpg`)
     - RPM / DNF: RPM package headers signed with `rpmsign` (`gpgcheck=1`) and `repodata/repomd.xml.asc` (`repo_gpgcheck=1`)
     - Arch Pacman: `*.pkg.tar.zst.sig` and `dsh-linux-*.db.sig` (enforced via `SigLevel = Required DatabaseRequired`)
     - Checksums: `SHA256SUMS.txt.asc`

2. **GitHub SLSA Build Provenance Attestations**
   Verify that any package or SBOM was built by this repository's GitHub Actions workflow directly from the recorded upstream commit:
   ```bash
   gh attestation verify <downloaded-file> -R xixu-me/dsh-linux
   ```

3. **SPDX SBOM**
   Every release includes `deepseek-harness-<version>-linux-<arch>.spdx.json` generated with a SHA-256-pinned `syft` binary.

## Key Rotation & Revocation Policy

- The signing key carries a 2-year expiration (`2028-12-07`) and is rotated before expiration with advance notice in `CHANGELOG.md` and release notes.
- Its expected fingerprint is pinned in [`toolchain.lock.json`](./toolchain.lock.json); CI refuses to sign if the imported secret key does not match.
- A revocation certificate is stored offline by the maintainer. In the event of key compromise, the revocation certificate will be published immediately to `https://xixu-me.github.io/dsh-linux/gpg.asc` and GitHub Releases, and a new key will be issued.

## Supply-Chain Hardening

- Upstream source is checked out by immutable commit SHA; npm dependencies use `pnpm install --frozen-lockfile`.
- External build tools (`nfpm`, `appimagetool`, `syft`, `actionlint`, `zizmor`) are pinned in [`toolchain.lock.json`](./toolchain.lock.json) with verified SHA-256 checksums.
- All GitHub Actions are pinned to 40-character commit SHAs, and build jobs run with strictly `contents: read` permissions (without access to signing keys or release write tokens).
- Published binary release tags are immutable; downstream packaging fixes publish a new revision tag (`-r2`, `-r3`, ...).

## Reporting a Vulnerability

- **Packaging, workflow, or signing issues in `dsh-linux`**: Please report privately via [GitHub Private Vulnerability Reporting](https://github.com/xixu-me/dsh-linux/security/advisories/new) or contact the maintainer directly. Do not open public issues for exploitable supply-chain or signing vulnerabilities.
- **Vulnerabilities in DeepSeek Harness itself**: Please report directly to the upstream project [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness).
