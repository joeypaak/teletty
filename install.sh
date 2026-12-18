#!/bin/sh
# Install or upgrade teletty from GitHub Releases (macOS and Linux).
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/joeypaak/teletty/main/install.sh | sh
#   TELETTY_VERSION=v0.1.0 curl -fsSL https://raw.githubusercontent.com/joeypaak/teletty/main/install.sh | sh
set -eu

REPO="${TELETTY_REPO:-joeypaak/teletty}"
VERSION="${TELETTY_VERSION:-}"
INSTALL_DIR="${TELETTY_INSTALL_DIR:-$HOME/.local/lib/teletty}"
BIN_DIR="${TELETTY_BIN_DIR:-$HOME/.local/bin}"

say() {
  printf '%s\n' "$*"
}

err() {
  printf 'teletty installer: %s\n' "$*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || err "required command not found: $1"
}

detect_os() {
  case "$(uname -s)" in
    Darwin) printf 'darwin' ;;
    Linux) printf 'linux' ;;
    *) err "unsupported OS: $(uname -s) (teletty binaries support macOS and Linux)" ;;
  esac
}

detect_arch() {
  os="$1"
  arch="$(uname -m)"
  if [ "$os" = "darwin" ] && [ "$arch" = "x86_64" ]; then
    # Prefer native arm64 binary when invoked under Rosetta 2 on Apple Silicon.
    if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || printf '0')" = "1" ]; then
      arch="arm64"
    fi
  fi
  case "$arch" in
    arm64 | aarch64) printf 'arm64' ;;
    x86_64 | amd64) printf 'x64' ;;
    *) err "unsupported CPU architecture: $arch" ;;
  esac
}

check_linux_libc() {
  if command -v ldd >/dev/null 2>&1; then
    if ldd --version 2>&1 | grep -qi musl; then
      err "standalone Linux builds require glibc; on musl systems install with Bun: bun add -g teletty"
    fi
  fi
}

download() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --proto '=https' --tlsv1.2 "$url" -o "$dest"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    err "curl or wget is required to download teletty"
  fi
}

sha256_file() {
  file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print $1}'
  else
    err "sha256sum or shasum is required to verify downloads"
  fi
}

main() {
  need_cmd tar
  need_cmd mktemp

  os="$(detect_os)"
  arch="$(detect_arch "$os")"
  if [ "$os" = "linux" ]; then
    check_linux_libc
  fi

  target="${os}-${arch}"
  archive="teletty-${target}.tar.gz"

  if [ -n "$VERSION" ]; then
    case "$VERSION" in
      v*) tag="$VERSION" ;;
      *) tag="v$VERSION" ;;
    esac
    base_url="https://github.com/${REPO}/releases/download/${tag}"
  else
    base_url="https://github.com/${REPO}/releases/latest/download"
  fi

  tmp_dir="$(mktemp -d)"
  staging=""
  trap 'rm -rf "$tmp_dir" ${staging:+"$staging"}' EXIT INT TERM

  say "Downloading teletty (${target})..."
  download "${base_url}/${archive}" "${tmp_dir}/${archive}"
  download "${base_url}/checksums.txt" "${tmp_dir}/checksums.txt"

  expected="$(awk -v name="$archive" '$2 == name { print $1; exit }' "${tmp_dir}/checksums.txt")"
  if [ -z "$expected" ]; then
    err "could not find checksum for ${archive} in checksums.txt"
  fi
  actual="$(sha256_file "${tmp_dir}/${archive}")"
  if [ "$expected" != "$actual" ]; then
    err "checksum mismatch for ${archive} (expected ${expected}, got ${actual})"
  fi

  mkdir -p "$(dirname "$INSTALL_DIR")" "$BIN_DIR"
  staging="${INSTALL_DIR}.new.$$"
  backup="${INSTALL_DIR}.old.$$"
  rm -rf "$staging" "$backup"
  mkdir -p "$staging"
  tar -xzf "${tmp_dir}/${archive}" --strip-components=1 -C "$staging"

  if [ ! -f "${staging}/teletty" ]; then
    err "unexpected archive layout: missing teletty binary"
  fi

  if [ -e "$INSTALL_DIR" ]; then
    mv "$INSTALL_DIR" "$backup"
  fi
  if ! mv "$staging" "$INSTALL_DIR"; then
    if [ -e "$backup" ]; then
      mv "$backup" "$INSTALL_DIR"
    fi
    err "failed to move teletty into ${INSTALL_DIR}"
  fi
  staging=""
  rm -rf "$backup"

  chmod 755 "${INSTALL_DIR}/teletty"
  ln -sf "${INSTALL_DIR}/teletty" "${BIN_DIR}/teletty"

  installed_version="$("${INSTALL_DIR}/teletty" --version 2>/dev/null || true)"
  if [ -n "$installed_version" ]; then
    say "Installed teletty ${installed_version} to ${BIN_DIR}/teletty"
  else
    say "Installed teletty to ${BIN_DIR}/teletty"
  fi

  case ":${PATH}:" in
    *":${BIN_DIR}:"*) ;;
    *)
      say ""
      say "Add ${BIN_DIR} to your PATH to run 'teletty' from anywhere:"
      say "  export PATH=\"${BIN_DIR}:\$PATH\""
      ;;
  esac
}

main "$@"
