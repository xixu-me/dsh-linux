#!/usr/bin/env bash
# Real installation, multi-distro compatibility, GUI/Xvfb, and CLI runtime
# verification for all 6 Linux formats:
#   .deb (Ubuntu 24.04 + Ubuntu 22.04 + Debian 12 + upgrade/reinstall + Xvfb GUI smoke),
#   .rpm (Fedora container), .pkg.tar.zst (Arch container / arm64 native),
#   .flatpak, .AppImage, .tar.gz
#
# Usage: scripts/verify-packages.sh <pkg-dir> <x64|arm64> <expected-version>

set -euo pipefail

PKG_DIR="${1:?Usage: scripts/verify-packages.sh <pkg-dir> <x64|arm64> <expected-version>}"
ARCH="${2:?Usage: scripts/verify-packages.sh <pkg-dir> <x64|arm64> <expected-version>}"
EXPECTED_VERSION="${3:?Usage: scripts/verify-packages.sh <pkg-dir> <x64|arm64> <expected-version>}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOCK_FILE="$REPO_ROOT/toolchain.lock.json"

FEDORA_IMAGE=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).dockerImages.fedora)" "$LOCK_FILE")
ARCH_IMAGE=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).dockerImages.archlinux)" "$LOCK_FILE")
UBUNTU22_IMAGE=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).dockerImages.ubuntu2204)" "$LOCK_FILE")
DEBIAN12_IMAGE=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).dockerImages.debian12)" "$LOCK_FILE")

ABS_DIR="$(cd "$PKG_DIR" && pwd)"
if [ "$ARCH" = "arm64" ]; then
  GNU_ARCH="aarch64"
else
  GNU_ARCH="x86_64"
fi

shopt -s nullglob
deb=("$ABS_DIR"/*.deb)
rpm_pkg=("$ABS_DIR"/*.rpm)
arch_pkg=("$ABS_DIR"/*.pkg.tar.zst)
targz=("$ABS_DIR"/*.tar.gz)
appimage=("$ABS_DIR"/*.AppImage)
flatpak_pkg=("$ABS_DIR"/*.flatpak)

test "${#deb[@]}" -eq 1
test "${#rpm_pkg[@]}" -eq 1
test "${#arch_pkg[@]}" -eq 1
test "${#targz[@]}" -eq 1
test "${#appimage[@]}" -eq 1
test "${#flatpak_pkg[@]}" -eq 1

assert_version() {
  local label="$1"
  local output="$2"
  echo "[${label}] CLI output: ${output}"
  if ! grep -Fq "$EXPECTED_VERSION" <<<"$output"; then
    echo "ERROR: [${label}] expected version ${EXPECTED_VERSION} in output" >&2
    exit 1
  fi
}

echo "================================================================"
echo "1/6 Verifying .deb install, reinstall, GUI smoke & CLI (${ARCH})"
echo "================================================================"
dpkg-deb --info "${deb[0]}"
dpkg-deb --contents "${deb[0]}" | grep -E '(/opt/deepseek-harness/deepseek-harness|/usr/bin/deepseek-harness|/usr/share/applications/deepseek-harness\.desktop)' >/dev/null
sudo apt-get install -y "${deb[0]}"
test -x /usr/bin/deepseek-harness
test -x /usr/bin/deepseek-harness-cli
SANDBOX_STAT=$(stat -c '%a %U:%G' /opt/deepseek-harness/chrome-sandbox)
echo "[deb] chrome-sandbox: ${SANDBOX_STAT}"
test "$SANDBOX_STAT" = "4755 root:root"
DEB_CLI_OUT=$(deepseek-harness-cli --version)
assert_version "deb-ubuntu24" "$DEB_CLI_OUT"

# Reinstall / upgrade idempotency check
sudo apt-get install -y --reinstall "${deb[0]}"
DEB_REINSTALL_OUT=$(deepseek-harness-cli --version)
assert_version "deb-reinstall" "$DEB_REINSTALL_OUT"

# Headless GUI startup smoke test under Xvfb (if installed)
if command -v xvfb-run >/dev/null 2>&1; then
  echo "[deb] Running Xvfb Electron GUI launch smoke test..."
  TMP_GUI_HOME=$(mktemp -d)
  set +e
  HOME="$TMP_GUI_HOME" XDG_CONFIG_HOME="$TMP_GUI_HOME/.config" DSH_HOME="$TMP_GUI_HOME/.dsh" \
    timeout 8s xvfb-run -a /usr/bin/deepseek-harness --no-sandbox --disable-gpu --disable-dev-shm-usage >/tmp/dsh-gui-smoke.log 2>&1
  GUI_RC=$?
  set -e
  rm -rf "$TMP_GUI_HOME"
  if [ "$GUI_RC" -ne 124 ] && [ "$GUI_RC" -ne 0 ]; then
    echo "ERROR: Electron GUI exited prematurely with status ${GUI_RC}" >&2
    cat /tmp/dsh-gui-smoke.log >&2 || true
    exit 1
  fi
  echo "[deb] Xvfb Electron GUI stayed alive cleanly (rc=${GUI_RC})."
fi

sudo apt-get purge -y deepseek-harness
test ! -e /usr/bin/deepseek-harness

DEB_BASENAME="$(basename "${deb[0]}")"
echo "--- Multi-distro .deb compatibility: Ubuntu 22.04 (${ARCH}) ---"
docker run --rm -v "${ABS_DIR}:/pkgs:ro" "$UBUNTU22_IMAGE" bash -c "
  set -euo pipefail
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq '/pkgs/${DEB_BASENAME}'
  OUT=\$(deepseek-harness-cli --version)
  echo \"[ubuntu-22.04] CLI output: \${OUT}\"
  grep -Fq '${EXPECTED_VERSION}' <<<\"\$OUT\"
"

echo "--- Multi-distro .deb compatibility: Debian 12 (${ARCH}) ---"
docker run --rm -v "${ABS_DIR}:/pkgs:ro" "$DEBIAN12_IMAGE" bash -c "
  set -euo pipefail
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq '/pkgs/${DEB_BASENAME}'
  OUT=\$(deepseek-harness-cli --version)
  echo \"[debian-12] CLI output: \${OUT}\"
  grep -Fq '${EXPECTED_VERSION}' <<<\"\$OUT\"
"

echo "================================================================"
echo "2/6 Verifying .rpm install & CLI in pinned Fedora container (${ARCH})"
echo "================================================================"
rpm -qpi "${rpm_pkg[0]}"
rpm -qpl "${rpm_pkg[0]}" | grep -E '(/opt/deepseek-harness/deepseek-harness|/usr/bin/deepseek-harness|/usr/share/applications/deepseek-harness\.desktop)' >/dev/null
RPM_BASENAME="$(basename "${rpm_pkg[0]}")"
docker run --rm -v "${ABS_DIR}:/pkgs:ro" "$FEDORA_IMAGE" bash -c "
  set -euo pipefail
  dnf install -y '/pkgs/${RPM_BASENAME}'
  test -x /usr/bin/deepseek-harness
  test -x /usr/bin/deepseek-harness-cli
  stat -c '%a %U:%G' /opt/deepseek-harness/chrome-sandbox | tee /dev/stderr | grep -qx '4755 root:root'
  OUT=\$(deepseek-harness-cli --version)
  echo \"[rpm] CLI output: \${OUT}\"
  grep -Fq '${EXPECTED_VERSION}' <<<\"\$OUT\"
  dnf remove -y deepseek-harness
"

echo "================================================================"
echo "3/6 Verifying .pkg.tar.zst install & CLI execution (${ARCH})"
echo "================================================================"
tar --zstd -tf "${arch_pkg[0]}" | grep -E '^(\.PKGINFO|opt/deepseek-harness/deepseek-harness|usr/bin/deepseek-harness|usr/share/applications/deepseek-harness\.desktop)$' >/dev/null
ARCH_BASENAME="$(basename "${arch_pkg[0]}")"
if [ "$ARCH" = "x64" ]; then
  docker run --rm -v "${ABS_DIR}:/pkgs:ro" "$ARCH_IMAGE" bash -c "
    set -euo pipefail
    pacman -Sy --noconfirm
    pacman -U --noconfirm '/pkgs/${ARCH_BASENAME}'
    test -x /usr/bin/deepseek-harness
    test -x /usr/bin/deepseek-harness-cli
    stat -c '%a %U:%G' /opt/deepseek-harness/chrome-sandbox | tee /dev/stderr | grep -qx '4755 root:root'
    OUT=\$(deepseek-harness-cli --version)
    echo \"[pkg.tar.zst] CLI output: \${OUT}\"
    grep -Fq '${EXPECTED_VERSION}' <<<\"\$OUT\"
    pacman -Rns --noconfirm deepseek-harness
  "
else
  # Official archlinux Docker image is x86_64-only; verify full extraction,
  # metadata, and native arm64 CLI execution directly on the arm64 runner.
  TMP_ARCH=$(mktemp -d)
  trap 'rm -rf "$TMP_ARCH"' EXIT
  tar --zstd -xf "${arch_pkg[0]}" -C "$TMP_ARCH"
  grep -Fq "arch = aarch64" "$TMP_ARCH/.PKGINFO"
  test -x "$TMP_ARCH/opt/deepseek-harness/deepseek-harness"
  test -x "$TMP_ARCH/opt/deepseek-harness/resources/runtime/cli/bin/dsh"
  ARCH_CLI_OUT=$("$TMP_ARCH/opt/deepseek-harness/resources/runtime/cli/bin/dsh" --version)
  assert_version "pkg.tar.zst-arm64" "$ARCH_CLI_OUT"
  rm -rf "$TMP_ARCH"
  trap - EXIT
fi

echo "================================================================"
echo "4/6 Verifying .flatpak install & CLI execution (${ARCH})"
echo "================================================================"
flatpak remote-add --user --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y --noninteractive --arch="${GNU_ARCH}" flathub org.freedesktop.Platform//25.08
flatpak install --user -y --noninteractive "${flatpak_pkg[0]}"
flatpak info --user com.deepseek.harness
TMP_XDG=$(mktemp -d)
chmod 700 "$TMP_XDG"
FLATPAK_CLI_OUT=$(XDG_RUNTIME_DIR="$TMP_XDG" flatpak run --user com.deepseek.harness --cli --version)
rm -rf "$TMP_XDG"
assert_version "flatpak" "$FLATPAK_CLI_OUT"
flatpak uninstall --user -y --noninteractive com.deepseek.harness

echo "================================================================"
echo "5/6 Verifying .AppImage extract-and-run CLI execution (${ARCH})"
echo "================================================================"
chmod +x "${appimage[0]}"
APPIMAGE_CLI_OUT=$("${appimage[0]}" --appimage-extract-and-run --cli --version)
assert_version "AppImage" "$APPIMAGE_CLI_OUT"

echo "================================================================"
echo "6/6 Verifying .tar.gz extract & CLI execution (${ARCH})"
echo "================================================================"
TMP_TAR=$(mktemp -d)
trap 'rm -rf "$TMP_TAR"' EXIT
tar -xzf "${targz[0]}" -C "$TMP_TAR"
EXTRACTED_DIR="$TMP_TAR/deepseek-harness-${EXPECTED_VERSION}-linux-${ARCH}"
test -x "$EXTRACTED_DIR/deepseek-harness"
test -f "$EXTRACTED_DIR/deepseek-harness.desktop"
test -f "$EXTRACTED_DIR/icon.png"
TARGZ_CLI_OUT=$("$EXTRACTED_DIR/resources/runtime/cli/bin/dsh" --version)
assert_version "tar.gz" "$TARGZ_CLI_OUT"
rm -rf "$TMP_TAR"
trap - EXIT

echo "ALL 6 PACKAGE FORMATS & MULTI-DISTRO CHECKS PASSED (${ARCH})!"
