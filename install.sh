#!/usr/bin/env bash
# lpad — EKD Digital Launchpad CLI installer
# One-line install:
#   curl -fsSL https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.sh | bash

set -euo pipefail

# Everything runs from main, called on the last line, so a cut-off download
# cannot run half a script.
main() {
  EKD_CLI_REPO="${LPAD_CLI_REPO:-ekddigital/lpad-cli}"
  # The release this script installs, and the SHA-256 of its bin/lpad.js.
  EKD_RELEASE="v0.4.0"
  EKD_RELEASE_SHA256="c71fc4fbf3f4a6a69cd2df2d6f0d049d84c107d624ddf7942d046e03e616db3b"
  EKD_REF="${LPAD_VERSION:-$EKD_RELEASE}"
  EKD_SHA256="${LPAD_SHA256:-}"
  if [[ -z "$EKD_SHA256" ]]; then
    if [[ "$EKD_CLI_REPO" != "ekddigital/lpad-cli" || "$EKD_REF" != "$EKD_RELEASE" ]]; then
      echo "ERROR: set LPAD_SHA256 when you change LPAD_CLI_REPO or LPAD_VERSION." >&2
      exit 1
    fi
    EKD_SHA256="$EKD_RELEASE_SHA256"
  fi
  EKD_RAW_BASE="https://raw.githubusercontent.com/${EKD_CLI_REPO}/${EKD_REF}"
  EKD_INSTALL_DIR="${LPAD_INSTALL_DIR:-$HOME/.local/bin}"
  EKD_NO_SHELL_HOOK="${LPAD_NO_SHELL_HOOK:-0}"

  if command -v curl >/dev/null 2>&1; then
    fetch_file() { curl -fsSL "$1" -o "$2"; }
  elif command -v wget >/dev/null 2>&1; then
    fetch_file() { wget -qO "$2" "$1"; }
  else
    echo "ERROR: curl or wget is required." >&2
    exit 1
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    sha256_of() { sha256sum "$1" | cut -d' ' -f1; }
  elif command -v shasum >/dev/null 2>&1; then
    sha256_of() { shasum -a 256 "$1" | cut -d' ' -f1; }
  else
    echo "ERROR: sha256sum or shasum is required to check the download." >&2
    exit 1
  fi

  detect_shell() {
    basename "${SHELL:-/bin/bash}"
  }

  get_rc_file() {
    case "$(detect_shell)" in
      zsh) echo "$HOME/.zshrc" ;;
      bash) echo "$HOME/.bashrc" ;;
      fish) echo "$HOME/.config/fish/config.fish" ;;
      *) echo "$HOME/.profile" ;;
    esac
  }

  in_file() {
    grep -qF "$1" "$2" 2>/dev/null
  }

  echo

  echo "Installing lpad (EKD Digital Launchpad CLI)..."
  mkdir -p "$EKD_INSTALL_DIR"

  TMP_BIN=$(mktemp)
  fetch_file "${EKD_RAW_BASE}/bin/lpad.js" "$TMP_BIN" || {
    rm -f "$TMP_BIN"
    echo "ERROR: failed to download lpad binary." >&2
    exit 1
  }

  ACTUAL_SHA256=$(sha256_of "$TMP_BIN")
  if [[ "$ACTUAL_SHA256" != "$EKD_SHA256" ]]; then
    rm -f "$TMP_BIN"
    echo "ERROR: checksum mismatch, nothing was installed." >&2
    echo "  expected $EKD_SHA256" >&2
    echo "  got      $ACTUAL_SHA256" >&2
    exit 1
  fi

  chmod 755 "$TMP_BIN"
  EKD_LIB_DIR="${LPAD_LIB_DIR:-$HOME/.local/share/lpad}"
  mkdir -p "$EKD_LIB_DIR"
  mv "$TMP_BIN" "${EKD_LIB_DIR}/lpad.mjs"
  ln -sfn "${EKD_LIB_DIR}/lpad.mjs" "${EKD_INSTALL_DIR}/lpad"
  echo "OK: installed ${EKD_INSTALL_DIR}/lpad"

  if [[ "$EKD_NO_SHELL_HOOK" != "1" ]]; then
    RC_FILE=$(get_rc_file)
    PATH_LINE="export PATH=\"${EKD_INSTALL_DIR}:\$PATH\""

    if ! in_file "$EKD_INSTALL_DIR" "$RC_FILE"; then
      mkdir -p "$(dirname "$RC_FILE")"
      {
        echo ""
        echo "# lpad — EKD Digital Launchpad CLI"
        echo "$PATH_LINE"
      } >> "$RC_FILE"
      echo "OK: added PATH entry to $RC_FILE"
    fi
  fi

  echo "Done. Run: source $(get_rc_file)"
}

main "$@"
