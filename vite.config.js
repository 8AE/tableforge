import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

function readGitCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  plugins: [{
    name: 'font-licenses',
    apply: 'build',
    buildStart() {
      for (const filename of ['Inter-OFL.txt', 'GeistMono-OFL.txt']) {
        const license = new URL(`./src/theme/fonts/${filename}`, import.meta.url);
        this.emitFile({
          type: 'asset',
          fileName: `assets/${filename}`,
          source: readFileSync(license),
        });
      }
    },
  }],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __GIT_COMMIT__: JSON.stringify(readGitCommit()),
  },
});
