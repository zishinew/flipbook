#!/bin/bash
# Builds "Flipbook.app" (the native Mac editor in mac/) next to this script.
# Double-click it, or drop an .flp or a plan (.json) on its icon.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HERE/Flipbook.app"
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

# icon: white "fl" (for flipbook) on the signature pink
ICON="$(mktemp -d)/AppIcon.iconset"
mkdir -p "$ICON"
"$PY" - "$ICON" "$HERE" <<'EOF'
import sys
from PIL import Image, ImageDraw, ImageFont
out, here = sys.argv[1], sys.argv[2]
S = 1024
im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
m = 100
d.rounded_rectangle((m, m, S - m, S - m), radius=185, fill=(255, 45, 111, 255))
f = ImageFont.truetype(here + "/fltut/assets/fonts/Geist-wght.woff2", 430)
try:
    f.set_variation_by_axes([720])
except Exception:
    pass
x0, y0, x1, y1 = d.textbbox((0, 0), "fl", font=f)
d.text(((S - (x1 - x0)) / 2 - x0, (S - (y1 - y0)) / 2 - y0 - 10), "fl", font=f, fill="white")
for s in (16, 32, 128, 256, 512):
    im.resize((s, s), Image.LANCZOS).save(f"{out}/icon_{s}x{s}.png")
    im.resize((s * 2, s * 2), Image.LANCZOS).save(f"{out}/icon_{s}x{s}@2x.png")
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
codesign --force --sign - "$APP" >/dev/null 2>&1 || true
touch "$APP"
echo "built: $APP"
