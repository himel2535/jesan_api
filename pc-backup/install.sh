#!/bin/bash
# Installs the Jesan backup program on a Mac. In Terminal:
#   curl -fsSL https://github.com/himel2535/jesan_api/releases/download/pc-backup/install.sh | bash
# Everything goes into this user's own folders; no administrator password is needed.
# Works with the bash 3.2 every Mac has.
set -euo pipefail

# In a function, so nothing runs before the whole script has arrived.
main() {
  local source="${JESAN_BACKUP_SOURCE:-https://github.com/himel2535/jesan_api/releases/download/pc-backup}"
  local app="$HOME/Library/Application Support/JesanBackup"
  local label='com.jesan.backup'
  local plist="$HOME/Library/LaunchAgents/$label.plist"

  if [ "$(uname -s)" != Darwin ]; then
    echo 'Eta shudhu Mac er jonno.' >&2
    exit 1
  fi

  # Node.js from its own maker, checked against the published checksum.
  local version='v22.24.0' arch sum
  # A Terminal running under Rosetta calls an Apple processor x86_64.
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then
    arch=arm64 sum=3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b
  else
    arch=x64 sum=c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741
  fi

  echo
  echo 'Jesan Backup boshano hocche...'
  mkdir -p "$app"
  chmod 700 "$app"

  local name="node-$version-darwin-$arch"
  local node="$app/$name/bin/node"
  if [ ! -x "$node" ]; then
    curl -fsSL --retry 3 -o "$app/node.tar.gz" "https://nodejs.org/dist/$version/$name.tar.gz"
    if ! echo "$sum  $app/node.tar.gz" | shasum -a 256 -c - >/dev/null; then
      rm -f "$app/node.tar.gz"
      echo 'Node.js download ta thik moto asheni. Abar cheshta korun.' >&2
      exit 1
    fi
    tar -xzf "$app/node.tar.gz" -C "$app" "$name/bin/node" "$name/LICENSE"
    rm -f "$app/node.tar.gz"
  fi
  curl -fsSL --retry 3 -o "$app/launcher.mjs" "$source/launcher.mjs"

  # The script itself arrives on the standard input, so the questions are asked on the terminal.
  local ok=0
  if [ -n "${JESAN_BACKUP_DATABASE_URL:-}" ]; then
    "$node" "$app/launcher.mjs" setup </dev/null || ok=$?
  else
    "$node" "$app/launcher.mjs" setup </dev/tty || ok=$?
  fi
  if [ "$ok" != 0 ]; then
    echo 'Boshano sesh hoyni. Uporer lekha ta dekhun, tarpor abar cheshta korun.' >&2
    exit 1
  fi

  # Every half hour (and at sign-in) the program looks whether a backup is owed, so a Mac that
  # was off or offline at the chosen time catches up.
  mkdir -p "$HOME/Library/LaunchAgents"
  rm -f "$plist"
  plutil -create xml1 "$plist"
  plutil -insert Label -string "$label" "$plist"
  plutil -insert ProgramArguments -json '[]' "$plist"
  plutil -insert ProgramArguments.0 -string "$node" "$plist"
  plutil -insert ProgramArguments.1 -string "$app/launcher.mjs" "$plist"
  plutil -insert ProgramArguments.2 -string check "$plist"
  plutil -insert StartInterval -integer 1800 "$plist"
  plutil -insert RunAtLoad -bool true "$plist"
  plutil -insert ProcessType -string Background "$plist"
  plutil -insert StandardOutPath -string "$app/launchd.txt" "$plist"
  plutil -insert StandardErrorPath -string "$app/launchd.txt" "$plist"
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  # Leaving takes a moment after bootout; a second try is enough.
  launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null ||
    { sleep 2; launchctl bootstrap "gui/$(id -u)" "$plist"; }

  if [ -z "${JESAN_BACKUP_DATABASE_URL:-}" ]; then
    open "$(plutil -extract folder raw -o - "$app/settings.json")" || true
  fi
}

main
