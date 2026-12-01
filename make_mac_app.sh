#!/bin/bash
# Builds Flipbook (the native Mac editor in mac/) and installs it as /Applications/Flipbook.app,
# so Spotlight and Launchpad find it. FLIPBOOK_APP=/some/where/Flipbook.app installs it there instead.
# Open it, or drop an .flp or a plan (.json) on its icon.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="${FLIPBOOK_APP:-/Applications/Flipbook.app}"
STAGE="$(mktemp -d)"
APP="$STAGE/Flipbook.app"                   # built here, then swapped in whole
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
PY="/Library/Frameworks/Python.framework/Versions/3.12/bin/python3"
[ -x "$PY" ] || PY="$(command -v python3)"

cd "$HERE/mac"
swift build -c release 2>&1 | grep -E "error|Compiling|Build complete" || true
BIN="$(swift build -c release --show-bin-path)/Flipbook"
[ -x "$BIN" ] || { echo "build failed"; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/Flipbook"
cp "$HERE/fltut/assets/fonts/Geist-wght.woff2" "$APP/Contents/Resources/"

# icon: the mark on the standard macOS icon shape (a full rounded square, so macOS 26 shows it as is
# instead of boxing it in a grey tile): pink, with a sound wave and its mirror image in white
ICON="$(mktemp -d)/AppIcon.iconset"
mkdir -p "$ICON"
"$PY" - "$ICON" <<'EOF'
import sys, math
from PIL import Image, ImageDraw
out = sys.argv[1]
S = 2048; k = S / 1024                      # drawn at 2x, then scaled down smooth

def icon(stroke):
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((100 * k, 100 * k, 924 * k, 924 * k), radius=185 * k, fill=(255, 45, 111, 255))
    r = stroke * 6.6 / 2 * k                # the mark's 100-unit box sits at 182..842
    for sign in (1, -1):
        for i in range(2401):
            u = i / 2400
            x = 22 + 56 * u
            y = 50 + sign * 19 * math.sin(math.pi * u) ** 1.1 * math.sin(3 * math.pi * u)
            cx, cy = (182 + 6.6 * x) * k, (182 + 6.6 * y) * k
            d.ellipse((cx - r, cy - r, cx + r, cy + r), fill="white")
    return im

big, small = icon(5.5), icon(8)            # tiny sizes get a heavier line so it doesn't vanish
for s in (16, 32, 128, 256, 512):
    for name, px in ((f"icon_{s}x{s}", s), (f"icon_{s}x{s}@2x", s * 2)):
        (small if px <= 64 else big).resize((px, px), Image.LANCZOS).save(f"{out}/{name}.png")
EOF
iconutil -c icns "$ICON" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>Flipbook</string>
  <key>CFBundleIdentifier</key><string>com.yearofziova.flipbook</string>
  <key>CFBundleName</key><string>Flipbook</string>
  <key>CFBundleDisplayName</key><string>Flipbook</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>FLTRepoRoot</key><string>$HERE</string>
  <key>FLTPython</key><string>$PY</string>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>FL Studio project</string>
      <key>CFBundleTypeExtensions</key><array><string>flp</string></array>
      <key>CFBundleTypeRole</key><string>Viewer</string>
    </dict>
    <dict>
      <key>CFBundleTypeName</key><string>Tutorial plan</string>
      <key>CFBundleTypeExtensions</key><array><string>json</string></array>
      <key>CFBundleTypeRole</key><string>Editor</string>
      <key>LSHandlerRank</key><string>Alternate</string>
    </dict>
  </array>
</dict>
</plist>
EOF
# sign with this Mac's own certificate when there is one (mac/make_signing_cert.sh makes it), so macOS
# remembers the Downloads/Desktop permission across rebuilds; ad hoc, it asks again after every build
SIGN_ID="${FLIPBOOK_SIGN_ID:-Flipbook Local Signing}"
if security find-certificate -c "$SIGN_ID" >/dev/null 2>&1; then
  codesign --force --timestamp=none --sign "$SIGN_ID" "$APP"
else
  echo "note: signing ad hoc, so macOS will ask for folder access again after each rebuild (run mac/make_signing_cert.sh once to fix)"
  codesign --force --sign - "$APP" >/dev/null 2>&1 || true
fi

# swap it in: the old one moves aside first, so a failed build never leaves you without an app
# (an open Flipbook keeps running; reopen it for the new one)
mkdir -p "$(dirname "$DEST")"
[ -e "$DEST" ] && mv "$DEST" "$STAGE/previous.app"
mv "$APP" "$DEST"
touch "$DEST"
"$LSREG" -f "$DEST" 2>/dev/null || true

# builds used to land in the repo: a second copy with the same id hides this one from Spotlight
if [ "$DEST" != "$HERE/Flipbook.app" ] && [ -d "$HERE/Flipbook.app" ]; then
  "$LSREG" -u "$HERE/Flipbook.app" 2>/dev/null || true
  rm -rf "$HERE/Flipbook.app"
fi
rm -rf "$STAGE"
mdimport "$DEST" >/dev/null 2>&1 || true
echo "installed: $DEST"
