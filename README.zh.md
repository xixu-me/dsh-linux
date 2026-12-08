# DeepSeek Harness Linux（`dsh-linux`）

[English](./README.md) | 汉语

面向 [DeepSeek Harness Desktop](https://github.com/deepseek-ai/deepseek-harness/tree/master/apps/desktop)（`apps/desktop`）的自动化 Linux 构建、GPG 签名打包与多发行版软件源发布流水线，原生提供 `x64` 与 `arm64` 双架构安装包。

> [!NOTE]
> 本项目为**非官方**社区打包仓库，与杭州深度求索人工智能基础技术研究有限公司无隶属关系。上游目前仅提供 macOS 与 Windows 安装包；本仓库发布的全部二进制均在 GitHub 托管的 Ubuntu 24.04 Runner 上由固定上游 Commit 直接构建，使用专用 RSA-4096 GPG 密钥全链路签名，并附带 SPDX SBOM 与 GitHub SLSA 构建来源证明。

## 支持格式与软件源

| 目标平台 / 发行版 | 格式与分发渠道 | CPU 架构 |
| :--- | :--- | :--- |
| Debian 12+ / Ubuntu 22.04+ / Mint | `.deb` + **GPG 签名 APT 源** | `x64`（`amd64`）、`arm64` |
| Fedora / RHEL / openSUSE | GPG 签名 `.rpm` + **GPG 签名 DNF 源** | `x64`（`x86_64`）、`arm64`（`aarch64`） |
| Arch Linux / Manjaro / CachyOS | GPG 签名 `.pkg.tar.zst` + **GPG 签名 Pacman 源** + **AUR `PKGBUILD`** | `x64`（`x86_64`）、`arm64`（`aarch64`） |
| 通用沙箱包 | `.flatpak` 单文件包（`com.deepseek.harness`） | `x64`（`x86_64`）、`arm64`（`aarch64`） |
| 通用可执行包 | `.AppImage` | `x64`（`x86_64`）、`arm64`（`aarch64`） |
| 通用便携包 | `.tar.gz`（确定性归档） | `x64`、`arm64` |
| 供应链元数据 | `*.spdx.json` SBOM + `SHA256SUMS.txt.asc` + SLSA Attestation | `x64`、`arm64` |

> [!IMPORTANT]
> 仅支持 **glibc** 发行版（CI 实测覆盖 Ubuntu 22.04、Ubuntu 24.04、Debian 12、Fedora 与 Arch Linux）。不提供 Alpine Linux（`.apk` / musl），因 Electron、内置 Node 运行时及 `@deepseek-ai/libreoffice-kit-linux-*-glibc` 均依赖 glibc。

## 通过包管理器安装（推荐，支持 GPG 校验与自动升级）

仓库 GPG 公钥指纹：`7D16 218B BADD 2069 DC81  ABE8 1FA9 C9A4 5A23 9368`（[`gpg.asc`](https://xixu-me.github.io/dsh-linux/gpg.asc)）。

### Debian / Ubuntu（APT）

```bash
curl -fsSL https://xixu-me.github.io/dsh-linux/gpg.asc | sudo gpg --dearmor -o /usr/share/keyrings/dsh-linux.gpg
curl -fsSL https://xixu-me.github.io/dsh-linux/dsh-linux.sources | sudo tee /etc/apt/sources.list.d/dsh-linux.sources >/dev/null
sudo apt update
sudo apt install deepseek-harness
```

### Fedora / RHEL（DNF）

```bash
sudo dnf config-manager addrepo --from-repofile=https://xixu-me.github.io/dsh-linux/dsh-linux.repo
sudo dnf install deepseek-harness
```

*（`dsh-linux.repo` 已同时强制开启 `gpgcheck=1` 与 `repo_gpgcheck=1`，自动通过 `gpg.asc` 校验软件包与仓库元数据签名。）*

### Arch Linux（Pacman 或 AUR `PKGBUILD`）

先导入并本地信任仓库 GPG 公钥：

```bash
curl -fsSL https://xixu-me.github.io/dsh-linux/gpg.asc | sudo pacman-key --add -
sudo pacman-key --lsign-key 7D16218BBADD2069DC81ABE81FA9C9A45A239368
```

在 `/etc/pacman.conf` 末尾追加（ARM64 请将 `x86_64` 替换为 `aarch64`）：

```ini
[dsh-linux-x86_64]
SigLevel = Required DatabaseRequired
Server = https://github.com/xixu-me/dsh-linux/releases/latest/download
```

执行安装与后续更新：

```bash
sudo pacman -Syu deepseek-harness
```

也可以使用自动更新的 [`PKGBUILD`](https://xixu-me.github.io/dsh-linux/aur/PKGBUILD) 与 [`SRCINFO`](https://xixu-me.github.io/dsh-linux/aur/SRCINFO) 通过 `makepkg` 构建：

```bash
mkdir -p deepseek-harness-bin && cd deepseek-harness-bin
curl -fsSLO https://xixu-me.github.io/dsh-linux/aur/PKGBUILD
makepkg -si
```

## 直接下载与通用格式

前往 [Releases](https://github.com/xixu-me/dsh-linux/releases) 页面下载对应架构产物：

- **Debian / Ubuntu（`.deb`）**：`sudo apt install ./deepseek-harness-<version>-linux-x64.deb`
- **Fedora / RHEL（`.rpm`）**：`sudo dnf install ./deepseek-harness-<version>-linux-x64.rpm`
- **Arch Linux（`.pkg.tar.zst`）**：`sudo pacman -U ./deepseek-harness-<version>-linux-x64.pkg.tar.zst`
- **Flatpak（`.flatpak`）**：`flatpak install --user ./deepseek-harness-<version>-linux-x64.flatpak && flatpak run com.deepseek.harness`
- **AppImage（`.AppImage`）**：`chmod +x deepseek-harness-<version>-linux-x64.AppImage && ./deepseek-harness-<version>-linux-x64.AppImage`
- **便携压缩包（`.tar.gz`）**：`tar -xzf deepseek-harness-<version>-linux-x64.tar.gz && ./deepseek-harness-<version>-linux-x64/deepseek-harness`

## 完整性与供应链验证

密钥指纹、轮换与撤销策略见 [`SECURITY.md`](./SECURITY.md)。

- **GPG 签名校验和**：
  ```bash
  curl -fsSL https://xixu-me.github.io/dsh-linux/gpg.asc | gpg --import
  gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
  ```
- **GitHub SLSA 构建来源证明**：
  ```bash
  gh attestation verify deepseek-harness-<version>-linux-x64.deb -R xixu-me/dsh-linux
  ```
- **SPDX SBOM**：每个 Release 均附带 `deepseek-harness-<version>-linux-{x64,arm64}.spdx.json`。

## 安装路径与内置 CLI

- **安装目录**：`/opt/deepseek-harness/`
- **桌面启动器**：`/usr/bin/deepseek-harness` 与 `/usr/share/applications/deepseek-harness.desktop`（注册 `dsh://` 协议）
- **内置 CLI**：`/usr/bin/deepseek-harness-cli`（指向 `/opt/deepseek-harness/resources/runtime/cli/bin/dsh`，避免与系统 `dsh` 包冲突）

如需以 `dsh` 命令调用内置 CLI：

```bash
mkdir -p ~/.local/bin
ln -sf /opt/deepseek-harness/resources/runtime/cli/bin/dsh ~/.local/bin/dsh
```

> [!TIP]
> Linux 安装包内已关闭应用内自更新，请通过发行版包管理器升级。随包分发的第三方组件（Electron、Node.js、Python、LibreOfficeKit 等）遵循其各自的上游许可证。
