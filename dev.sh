#!/usr/bin/env bash
# Launch the server and web dev servers in two separate terminal windows.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Keep the shell alive after the dev server exits so errors stay readable.
# Detached (setsid + &) because some terminals (ptyxis) block until the window closes.
run() { # run <dir> <title>
  local cmd="cd '$ROOT/$1' && npm run dev; echo; echo '[$2 exited]'; exec bash"
  local -a argv
  case "$TERM_BIN" in
    *ptyxis*)                 argv=(--new-window --title="$2" -- bash -c "$cmd") ;;
    *gnome-terminal*|*tilix*) argv=(--window --title="$2" -- bash -c "$cmd") ;;
    *konsole*)                argv=(--new-tab -p tabtitle="$2" -e bash -c "$cmd") ;;
    *)                        argv=(-e bash -c "$cmd") ;;
  esac
  setsid "$TERM_BIN" "${argv[@]}" >/dev/null 2>&1 &
  disown
}

TERM_BIN=""
for t in ptyxis gnome-terminal konsole xfce4-terminal kitty alacritty wezterm xterm x-terminal-emulator; do
  if command -v "$t" >/dev/null; then TERM_BIN="$(command -v "$t")"; break; fi
done
[ -n "$TERM_BIN" ] || { echo "No terminal emulator found. Run 'npm run dev' in server/ and web/ manually."; exit 1; }

run server "head_academic server"
run web    "head_academic web"

echo "Launched with $(basename "$TERM_BIN"): server and web in separate windows."
# Vite falls back to 5174+ if 5173 is taken, but the server only allows 5173 (config.webOrigin),
# so CORS would fail silently. Warn instead of guessing.
if ss -ltn 2>/dev/null | grep -q ':5173 '; then
  echo "WARNING: port 5173 is already in use, so web will bind 5174+ and the server will reject it."
  echo "         Free 5173, or set webOrigin in server/src/config.ts to the port Vite reports."
fi
