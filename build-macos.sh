#!/usr/bin/env bash
set -euo pipefail

if [[ $(uname -s) != Darwin ]]; then
    echo "Das App-Paket wird auf macOS mit .NET 10 SDK und Xcode Command Line Tools gebaut." >&2
    exit 1
fi

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
output_dir="${1:-"$project_root/outputs/macos"}"
mkdir -p "$output_dir"
output_dir="$(cd -- "$output_dir" && pwd)"

version="$(sed -nE 's/^.*const string Version = "([0-9]+\.[0-9]+\.[0-9]+)";.*$/\1/p' "$project_root/src/Launcher.cs")"
if [[ -z "$version" ]]; then
    echo "Die Versionsnummer fehlt in src/Launcher.cs." >&2
    exit 1
fi

staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT
app="$staging/Bitfux CSV-Statistikviewer.app"
name=Bitfux_CSV-Statistikviewer
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

for arch in arm64 x64; do
    dotnet publish "$project_root/src/macos/Bitfux.Mac.csproj" \
        -c Release -r "osx-$arch" --self-contained true \
        -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true \
        -p:DebugType=none -p:DebugSymbols=false \
        --artifacts-path "$staging/build" -o "$staging/$arch"
done

xcrun lipo -create "$staging/arm64/$name" "$staging/x64/$name" -output "$app/Contents/MacOS/$name"
xcrun lipo -verify_arch arm64 x86_64 "$app/Contents/MacOS/$name"
chmod 755 "$app/Contents/MacOS/$name"

cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>Bitfux CSV-Statistikviewer</string>
    <key>CFBundleIdentifier</key><string>at.bitfux.csv-statistikviewer</string>
    <key>CFBundleExecutable</key><string>$name</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleIconFile</key><string>Bitfux.icns</string>
    <key>CFBundleShortVersionString</key><string>$version</string>
    <key>CFBundleVersion</key><string>$version</string>
    <key>LSMinimumSystemVersion</key><string>14.0</string>
    <key>LSUIElement</key><true/>
</dict>
</plist>
EOF

# Preserve the original favicon PNGs inside the macOS icon container.
python3 - "$project_root/Logo" "$app/Contents/Resources/Bitfux.icns" <<'PY'
from pathlib import Path
import struct
import sys

source = Path(sys.argv[1])
chunks = []
for size, kind in [(16, b"icp4"), (32, b"icp5"), (128, b"ic07"), (256, b"ic08")]:
    png = (source / f"Favicon_{size}x{size}.png").read_bytes()
    chunks.append(kind + struct.pack(">I", len(png) + 8) + png)
data = b"".join(chunks)
Path(sys.argv[2]).write_bytes(b"icns" + struct.pack(">I", len(data) + 8) + data)
PY

plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
zip="$output_dir/${name}_macOS-universal.zip"
ditto -c -k --sequesterRsrc --keepParent "$app" "$staging/app.zip"
mv -f -- "$staging/app.zip" "$zip"
printf '%s\n' "$zip"
