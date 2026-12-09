#!/usr/bin/env bash
set -euo pipefail

# One-click macOS pull, build, and overwrite root .app / binary script
# Requires: Xcode Command Line Tools + Rust toolchain (rustup)

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# Load Rust, Homebrew, and NVM into PATH (important when launched via Finder .command)
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -f "$HOME/.cargo/env" ]; then
  # shellcheck disable=SC1090
  source "$HOME/.cargo/env"
fi
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1090
  source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

echo "==> [1/4] Stopping running app (if any)..."
pkill -x "codebuddy-desktop-manager" >/dev/null 2>&1 || true
pkill -x "CodeBuddy CLI Manager" >/dev/null 2>&1 || true

echo "==> [2/4] Pulling latest code (git pull)..."
git pull

echo "==> [3/4] Checking Rust toolchain..."
if ! command -v cargo >/dev/null 2>&1; then
  echo "Error: cargo not found. Install Rust from https://rustup.rs"
  exit 1
fi

echo "==> [4/4] Building Release for macOS..."
if command -v npx >/dev/null 2>&1; then
  npx --yes @tauri-apps/cli@2 build
  APP_SRC="src-tauri/target/release/bundle/macos/CodeBuddy CLI Manager.app"
  if [ -d "$APP_SRC" ]; then
    rm -rf "$SCRIPT_DIR/CodeBuddy CLI Manager.app"
    cp -R "$APP_SRC" "$SCRIPT_DIR/CodeBuddy CLI Manager.app"
    echo "==> Done! Updated: $SCRIPT_DIR/CodeBuddy CLI Manager.app"
    echo "==> DMG (if generated): src-tauri/target/release/bundle/dmg/"
  else
    echo "==> Build finished. Check src-tauri/target/release/bundle/macos/"
  fi
else
  echo "==> npx not found, building standalone binary via cargo..."
  cargo build --release --manifest-path src-tauri/Cargo.toml
  cp -f "src-tauri/target/release/codebuddy-desktop-manager" "$SCRIPT_DIR/codebuddy-desktop-manager"
  chmod +x "$SCRIPT_DIR/codebuddy-desktop-manager"
  echo "==> Done! Updated: $SCRIPT_DIR/codebuddy-desktop-manager"
fi
