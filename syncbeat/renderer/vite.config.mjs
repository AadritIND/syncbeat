import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(dir, '..');
const repoDir = path.resolve(appDir, '..');
const target = process.env.SYNCBEAT_TARGET || 'desktop';

/**
 * Android build: swap the browser <audio> player for the native Media3 player
 * and bundle the ported InnerTube helpers that talk to the OkHttp bridge.
 */
function mobilePlayerPlugin() {
  const PLAYER = '\0syncbeat:mobile-player';
  const YOUTUBE = '\0syncbeat:mobile-youtube';
  const HTTP = '\0syncbeat:mobile-http';
  return {
    name: 'syncbeat-mobile-player',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === 'virtual:syncbeat-mobile-player') return PLAYER;
      if (id === 'virtual:syncbeat-mobile-youtube') return YOUTUBE;
      if (id === 'virtual:syncbeat-mobile-http') return HTTP;
      if (
        target === 'mobile' &&
        id === './player.js' &&
        importer &&
        /lib[\\/]useSyncBeat\.js$/.test(importer)
      ) {
        return PLAYER;
      }
      return null;
    },
    load(id) {
      if (id === HTTP) {
        return fs.readFileSync(path.join(appDir, 'mobile', 'web', 'native', 'http.js'), 'utf8');
      }
      if (id === PLAYER) {
        const source = fs.readFileSync(path.join(appDir, 'mobile', 'web', 'player.js'), 'utf8');
        return source.replace(
          "import { resolveAudio } from './native/youtube.js';",
          "import { resolveAudio } from 'virtual:syncbeat-mobile-youtube';"
        );
      }
      if (id === YOUTUBE) {
        let youtube = fs.readFileSync(path.join(appDir, 'electron', 'youtube.js'), 'utf8');
        youtube = youtube.replace(/^'use strict';\s*/, '');
        youtube = youtube.replaceAll('await fetch(', 'await httpFetch(');
        youtube = youtube.replace(
          /module\.exports = \{[\s\S]*$/m,
          'export { search, suggestions, related, resolveAudio, forgetStream };\n'
        );
        return `import { httpFetch } from 'virtual:syncbeat-mobile-http';\n\n${youtube}`;
      }
      return null;
    },
  };
}

const outDir =
  target === 'mobile'
    ? path.join(appDir, 'mobile', 'www')
    : target === 'web'
      ? path.join(repoDir, 'website', 'app')
      : path.join(appDir, 'ui-dist');

export default defineConfig({
  root: dir,
  base: './',
  plugins: [react(), ...(target === 'mobile' ? [mobilePlayerPlugin()] : [])],
  build: {
    outDir,
    emptyOutDir: true,
    assetsDir: 'bundle',
    sourcemap: false,
  },
});
