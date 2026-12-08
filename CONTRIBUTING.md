# Contributing to `dsh-linux`

Thank you for your interest in improving Linux packaging and distribution for DeepSeek Harness Desktop!

## Scope

This repository maintains **Linux build patches, packaging definitions, repository metadata generators, and CI/CD workflows** for [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness).

- Bugs in the core DeepSeek Harness application should be reported upstream at `deepseek-ai/deepseek-harness`.
- Linux packaging, desktop integration (`.desktop`, icons, `dsh://` URL handler, `chrome-sandbox`), distro repository, and CI issues belong here.

## Local Checks Before Submitting a PR

1. Run unit tests and syntax checks (requires Node.js 24):
   ```bash
   for f in scripts/*.mjs tests/*.test.mjs; do node --check "$f"; done
   node --test tests/*.test.mjs
   ```
2. Lint shell scripts if `shellcheck` is installed:
   ```bash
   shellcheck scripts/verify-packages.sh packaging/postinstall.sh packaging/postremove.sh packaging/appimage/AppRun packaging/flatpak/deepseek-harness-flatpak.sh
   ```
3. Keep all GitHub Actions pinned to full 40-character commit SHAs and maintain minimal per-job `permissions`.
4. When updating external tools or container images, update [`toolchain.lock.json`](./toolchain.lock.json) with verified SHA-256 digests.

## Downstream Revision Policy

Published release tags are immutable. If a packaging fix is required for an already-released upstream version, increment `pkg_release` (`2`, `3`, ...) when dispatching `Build & Release Linux Desktop`, which publishes `<upstream-tag>-r<N>` without mutating existing binaries.
