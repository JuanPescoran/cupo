import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

export default defineConfig({
  testDir: 'e2e',
  // La primera vez: npx playwright install chromium
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'computadora', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'celular', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } },
  ],
  webServer: {
    command: 'node src/server.ts',
    url: `http://localhost:${PORT}/entrar`,
    env: { PORT: String(PORT), DB_PATH: join(mkdtempSync(join(tmpdir(), 'cupo-e2e-')), 'cupo.db') },
  },
});
