// Builds the macOS Now Playing helper and wraps it in a faceless app bundle.
// Runs on macOS (CI or a Mac): npm run mac:helper
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') {
  console.log('Skipping the macOS Now Playing helper: this is not a Mac.');
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'native', 'nowplaying-bridge.swift');
const bundle = path.join(root, 'native', 'NowPlayingBridge.app');
const contents = path.join(bundle, 'Contents');
const binary = path.join(contents, 'MacOS', 'nowplaying-bridge');
const work = path.join(root, 'native', '.build');

fs.rmSync(bundle, { recursive: true, force: true });
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
fs.mkdirSync(work, { recursive: true });

const parts = [];
for (const [arch, target] of [
  ['arm64', 'arm64-apple-macos11'],
  ['x86_64', 'x86_64-apple-macos11'],
]) {
  const out = path.join(work, `helper-${arch}`);
  execFileSync('swiftc', ['-O', '-swift-version', '5', '-target', target, source, '-o', out], {
    stdio: 'inherit',
  });
  parts.push(out);
}
execFileSync('lipo', ['-create', ...parts, '-output', binary], { stdio: 'inherit' });

fs.writeFileSync(
  path.join(contents, 'Info.plist'),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>com.syncbeat.app.nowplaying</string>
  <key>CFBundleName</key><string>syncBeat</string>
  <key>CFBundleDisplayName</key><string>syncBeat</string>
  <key>CFBundleExecutable</key><string>nowplaying-bridge</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
`
);

// Re-sign after lipo; arm64 Macs refuse unsigned binaries.
execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
fs.rmSync(work, { recursive: true, force: true });
console.log('Built', bundle);
