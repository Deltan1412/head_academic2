#!/usr/bin/env bash
# Build head_academic.dmg. MUST run on macOS (hdiutil is macOS-only).
#
#   ./macos/build-dmg.sh        -> macos/head_academic.dmg
#
# The .dmg holds a .app whose only job is to copy the source into ~/head_academic,
# npm install, build the UI, and open a Terminal running the server. Node and a
# logged-in `claude` CLI must already exist on the target Mac — nothing here bundles them.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/macos/head_academic.dmg"
STAGE="$(mktemp -d)"
APP="$STAGE/head_academic.app"
trap 'rm -rf "$STAGE"' EXIT

command -v hdiutil >/dev/null || { echo "hdiutil not found — build this on a Mac."; exit 1; }
command -v npm >/dev/null || { echo "npm not found — the build Mac needs Node 20+ installed."; exit 1; }

mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>head_academic</string>
  <key>CFBundleIdentifier</key><string>io.wildcats.head-academic</string>
  <key>CFBundleVersion</key><string>3.0.0</string>
  <key>CFBundleShortVersionString</key><string>3.0.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>head_academic</string>
</dict></plist>
PLIST

# Finder launches this with a bare PATH, so it does nothing but hand run.sh to Terminal.
# Terminal starts a login shell, which picks up nvm/homebrew node and shows npm progress.
# No Terminal, no window: start the server detached, open the browser, exit.
# Finder gives GUI apps a bare PATH, so node has to be found by probing.
cat > "$APP/Contents/MacOS/head_academic" <<'LAUNCH'
#!/bin/bash
set -uo pipefail
SRC="$(cd "$(dirname "$0")/../Resources/app" && pwd)"
DEST="$HOME/head_academic"
URL="http://localhost:3000"

# The only user-visible channel when there is no terminal.
fail() { osascript -e "display alert \"head_academic\" message \"$1\"" >/dev/null 2>&1; exit 1; }

for c in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.nvm/versions/node/"*/bin/node; do
  [ -x "$c" ] && { NODE="$c"; break; }
done
[ -n "${NODE:-}" ] || fail "Node.js 20 or newer is required. Install it from nodejs.org, then open this app again."
export PATH="$(dirname "$NODE"):$PATH"

# Already running (this app was opened twice)? Just bring the page up.
curl -sf -m 2 "$URL/api/health" >/dev/null && { open "$URL"; exit 0; }

# The vault lives in DEST, so an existing install is never overwritten.
[ -d "$DEST" ] || cp -R "$SRC" "$DEST" || fail "Could not install to $DEST."

nohup npm start --prefix "$DEST/server" >>"$DEST/launch.log" 2>&1 &
disown

for _ in $(seq 40); do   # up to ~20s for the port to bind
  curl -sf -m 1 "$URL/api/health" >/dev/null && { open "$URL"; exit 0; }
  sleep 0.5
done
fail "The server did not start. See $DEST/launch.log"
LAUNCH

chmod +x "$APP/Contents/MacOS/head_academic"

# Payload: the repo minus build output, secrets, and history.
PAYLOAD="$APP/Contents/Resources/app"
rsync -a --exclude node_modules --exclude .git --exclude 'web/dist' \
      --exclude 'server/.env' --exclude 'server/logs' --exclude macos \
      "$ROOT/" "$PAYLOAD/"

# Install and build HERE, not on first launch — that is what lets the app start
# silently instead of needing a Terminal to show npm progress for three minutes.
echo "Installing dependencies and building the UI into the payload ..."
npm install --prefix "$PAYLOAD/server"
npm install --prefix "$PAYLOAD/web"
npm run build --prefix "$PAYLOAD/web"
rm -rf "$PAYLOAD/web/node_modules"   # build-only, ~100MB, never used at runtime

ln -s /Applications "$STAGE/Applications"
rm -f "$OUT"
hdiutil create -volname head_academic -srcfolder "$STAGE" -ov -format UDZO "$OUT"
echo "Built $OUT"
