# DeepSeek Harness Linux (`dsh-linux`)

English | [汉语](./README.zh.md)

Automated Linux build, GPG-signed packaging, and distro repository pipeline for [DeepSeek Harness Desktop](https://github.com/deepseek-ai/deepseek-harness/tree/master/apps/desktop) (`apps/desktop`), delivering native `x64` and `arm64` packages for glibc-based Linux distributions.

> [!NOTE]
> This is an **unofficial** community packaging repository and is not affiliated with or endorsed by Hangzhou DeepSeek Artificial Intelligence Co., Ltd. Official upstream releases currently package only macOS and Windows installers. All binaries published here are built from pinned upstream commits on GitHub-hosted Ubuntu 24.04 runners, signed with a dedicated RSA-4096 GPG key, accompanied by SPDX SBOMs and GitHub SLSA Build Provenance attestations.

## Supported Formats & Repositories

| Target / Distribution | Formats & Channels | Architectures |
| :--- | :--- | :--- |
| Debian 12+ / Ubuntu 22.04+ / Mint | `.deb` + **GPG-signed APT repository** | `x64` (`amd64`), `arm64` |
| Fedora / RHEL / openSUSE | GPG-signed `.rpm` + **GPG-signed DNF repository** | `x64` (`x86_64`), `arm64` (`aarch64`) |
| Arch Linux / Manjaro / CachyOS | GPG-signed `.pkg.tar.zst` + **GPG-signed Pacman repository** + **AUR `PKGBUILD`** | `x64` (`x86_64`), `arm64` (`aarch64`) |
| Universal (Sandboxed) | `.flatpak` single-file bundle (`com.deepseek.harness`) | `x64` (`x86_64`), `arm64` (`aarch64`) |
| Universal (Executable) | `.AppImage` | `x64` (`x86_64`), `arm64` (`aarch64`) |
| Universal (Portable) | `.tar.gz` (deterministic archive) | `x64`, `arm64` |
| Supply Chain Metadata | `*.spdx.json` SBOM + `SHA256SUMS.txt.asc` + SLSA Attestations | `x64`, `arm64` |

> [!IMPORTANT]
> Only **glibc** Linux distributions are supported (CI-tested on Ubuntu 22.04, Ubuntu 24.04, Debian 12, Fedora, and Arch Linux). Alpine Linux (`.apk` / musl) is intentionally omitted because Electron, the bundled Node runtime, and `@deepseek-ai/libreoffice-kit-linux-*-glibc` require glibc.

## Installation via GPG-Signed Package Managers (Recommended)

Public GPG key fingerprint: `7D16 218B BADD 2069 DC81  ABE8 1FA9 C9A4 5A23 9368` ([`gpg.asc`](https://xixu-me.github.io/dsh-linux/gpg.asc)).

### Debian / Ubuntu (APT)

```bash
curl -fsSL https://xixu-me.github.io/dsh-linux/gpg.asc | sudo gpg --dearmor -o /usr/share/keyrings/dsh-linux.gpg
curl -fsSL https://xixu-me.github.io/dsh-linux/dsh-linux.sources | sudo tee /etc/apt/sources.list.d/dsh-linux.sources >/dev/null
sudo apt update
sudo apt install deepseek-harness
```

### Fedora / RHEL (DNF)

```bash
sudo dnf config-manager addrepo --from-repofile=https://xixu-me.github.io/dsh-linux/dsh-linux.repo
sudo dnf install deepseek-harness
```

*(Both `gpgcheck=1` and `repo_gpgcheck=1` are enforced automatically via `https://xixu-me.github.io/dsh-linux/gpg.asc`.)*

### Arch Linux (Pacman or AUR `PKGBUILD`)

Import and locally sign the repository GPG key:

```bash
curl -fsSL https://xixu-me.github.io/dsh-linux/gpg.asc | sudo pacman-key --add -
sudo pacman-key --lsign-key 7D16218BBADD2069DC81ABE81FA9C9A45A239368
```

Append the repository to `/etc/pacman.conf` (replace `x86_64` with `aarch64` on ARM64):

```ini
[dsh-linux-x86_64]
SigLevel = Required DatabaseRequired
Server = https://github.com/xixu-me/dsh-linux/releases/latest/download
```

Then install and upgrade via `pacman`:

```bash
sudo pacman -Syu deepseek-harness
```

Alternatively, build with `makepkg` using the auto-updated [`PKGBUILD`](https://xixu-me.github.io/dsh-linux/aur/PKGBUILD) and [`SRCINFO`](https://xixu-me.github.io/dsh-linux/aur/SRCINFO):

```bash
mkdir -p deepseek-harness-bin && cd deepseek-harness-bin
curl -fsSLO https://xixu-me.github.io/dsh-linux/aur/PKGBUILD
makepkg -si
```

## Direct Download & Universal Formats

Download packages directly from the [Releases](https://github.com/xixu-me/dsh-linux/releases) page:

- **Debian / Ubuntu (`.deb`)**: `sudo apt install ./deepseek-harness-<version>-linux-x64.deb`
- **Fedora / RHEL (`.rpm`)**: `sudo dnf install ./deepseek-harness-<version>-linux-x64.rpm`
- **Arch Linux (`.pkg.tar.zst`)**: `sudo pacman -U ./deepseek-harness-<version>-linux-x64.pkg.tar.zst`
- **Flatpak (`.flatpak`)**: `flatpak install --user ./deepseek-harness-<version>-linux-x64.flatpak && flatpak run com.deepseek.harness`
- **AppImage (`.AppImage`)**: `chmod +x deepseek-harness-<version>-linux-x64.AppImage && ./deepseek-harness-<version>-linux-x64.AppImage`
- **Portable (`.tar.gz`)**: `tar -xzf deepseek-harness-<version>-linux-x64.tar.gz && ./deepseek-harness-<version>-linux-x64/deepseek-harness`

## Verification & Supply-Chain Security

See [`SECURITY.md`](./SECURITY.md) for key fingerprint, rotation, and revocation policy.

- **GPG-Signed SHA-256 Checksums**:
  ```bash
  curl -fsSL https://xixu-me.github.io/dsh-linux/gpg.asc | gpg --import
  gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
  ```
- **GitHub SLSA Build Provenance Attestation**:
  ```bash
  gh attestation verify deepseek-harness-<version>-linux-x64.deb -R xixu-me/dsh-linux
  ```
- **SPDX SBOM**: Every release includes `deepseek-harness-<version>-linux-{x64,arm64}.spdx.json`.

## Installed Files & CLI

- **Application root**: `/opt/deepseek-harness/`
- **Desktop launcher**: `/usr/bin/deepseek-harness` and `/usr/share/applications/deepseek-harness.desktop` (registers the `dsh://` URL scheme)
- **Bundled CLI**: `/usr/bin/deepseek-harness-cli` (symlinked to `/opt/deepseek-harness/resources/runtime/cli/bin/dsh` to avoid conflicting with the system `dsh` package)

If you want to invoke the bundled CLI as `dsh`:

```bash
mkdir -p ~/.local/bin
ln -sf /opt/deepseek-harness/resources/runtime/cli/bin/dsh ~/.local/bin/dsh
```

> [!TIP]
> Auto-update is disabled inside Linux packages because updates are managed by your distro package manager. Bundled third-party components (Electron, Node.js, Python, LibreOfficeKit, etc.) remain subject to their respective upstream licenses.

## Architecture & Pipeline

1. **[Check Upstream Releases](./.github/workflows/check-upstream.yml)** polls `deepseek-ai/deepseek-harness` every 6 hours for new `dsh-v*` releases.
2. **[Build & Release Linux Desktop](./.github/workflows/build-and-release.yml)** uses least-privilege per-job permissions, commit-SHA-pinned Actions, and SHA-256-locked tools in [`toolchain.lock.json`](./toolchain.lock.json):
   - Checks out the immutable upstream commit SHA and applies fail-fast patches via [`scripts/apply-linux-patches.mjs`](./scripts/apply-linux-patches.mjs).
   - Builds and smoke-tests the Linux Electron app on `ubuntu-24.04` (`x64`) and `ubuntu-24.04-arm` (`arm64`) with `contents: read` only.
   - Packages `.deb`, `.rpm`, `.pkg.tar.zst`, `.tar.gz`, `.AppImage`, `.flatpak`, and `*.spdx.json` SBOM with `SOURCE_DATE_EPOCH`.
   - Runs pre-release real install tests across Ubuntu 24.04 (including reinstall & Xvfb GUI smoke), Ubuntu 22.04, Debian 12, Fedora, Arch Linux, Flatpak, AppImage, and tarball via [`scripts/verify-packages.sh`](./scripts/verify-packages.sh).
   - Signs RPMs (`rpmsign`), APT `InRelease`, RPM `repomd.xml.asc`, Arch `.sig`/`.db.sig`, and `SHA256SUMS.txt.asc`, attaches SLSA attestations, publishes an immutable GitHub Release, deploys GitHub Pages, cleans up temporary build artifacts, and verifies live signed APT/DNF/Pacman installs.
