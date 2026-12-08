# Changelog

All notable downstream packaging and infrastructure changes to `dsh-linux` are documented in this file.
For application-level changes, refer to the upstream [deepseek-ai/deepseek-harness releases](https://github.com/deepseek-ai/deepseek-harness/releases).

## [Unreleased]

## [dsh-v0.2.3-alpha.4-r2] - 2026-12-08

### Security & Supply Chain
- Enforce mandatory RSA-4096 GPG signing across APT (`InRelease` / `Release.gpg` + `Signed-By`), RPM (`rpmsign` + `gpgcheck=1` + `repo_gpgcheck=1`), Arch Pacman (`*.pkg.tar.zst.sig` + `*.db.sig` + `SigLevel = Required DatabaseRequired`), and `SHA256SUMS.txt.asc`.
- Restrict all GitHub Actions workflows to global `permissions: contents: read` with per-job minimal permissions and 40-character commit SHA pinning.
- Enforce release immutability: prevent overwriting published binary tags, introduce `-r<N>` downstream revision tags, and verify `SHA256SUMS.txt` + SLSA attestations before metadata-only reuse.
- Remove AUR `SKIP` checksum fallback; fail fast if required checksums are missing.
- Pin `node` (`24.22.3`), `nfpm` (`2.49.0`), `appimagetool` (`1.9.1`), `syft` (`1.57.2`), `actionlint`, `zizmor`, and Docker test images by SHA-256 digest in `toolchain.lock.json`.
- Add `SOURCE_DATE_EPOCH` deterministic timestamps and SPDX SBOM (`*.spdx.json`) artifacts.

### Testing, CI & Governance
- Add `ci.yml` running `node:test` unit tests, `shellcheck`, `actionlint`, `zizmor`, and `appstreamcli validate`.
- Expand pre-release verification with Ubuntu 22.04 and Debian 12 `.deb` compatibility containers, reinstall/purge checks, and `xvfb-run` Electron GUI launch smoke tests.
- Add `SECURITY.md`, `CONTRIBUTING.md`, `README.zh.md`, `CHANGELOG.md`, and issue templates.

## [dsh-v0.2.3-alpha.4] - 2026-12-08

- Initial Linux `x64` and `arm64` build & release pipeline for `.deb`, `.rpm`, `.pkg.tar.zst`, `.flatpak`, `.AppImage`, and `.tar.gz`.
- Automated APT, Fedora/RHEL DNF (GitHub Pages), and Arch Pacman repositories + AUR `PKGBUILD`/`SRCINFO`.
- GitHub SLSA Build Provenance attestations and real-install verification workflow.
