import { defineConfig } from '@playwright/test';
// Needs the world server: `pnpm worker:dev`, which is started here unless it is running.
export default defineConfig({
  testDir: 'tests/browser', timeout: 30_000, workers: 3, fullyParallel: true,
  use: { actionTimeout: 4000, baseURL: 'http://localhost:5174', viewport: { width: 1280, height: 800 }, launchOptions: { executablePath: process.env.CHROMIUM || undefined, args: ['--enable-unsafe-swiftshader'] } },
  webServer: [
    { command: 'pnpm dev --port 5174 --strictPort --host 127.0.0.1', url: 'http://localhost:5174', reuseExistingServer: true },
    // The published build with no world server and no sign-in.
    { command: 'VITE_WORLD_URL= VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= pnpm build && pnpm preview --port 5175 --strictPort', url: 'http://localhost:5175' },
    { command: 'pnpm worker:dev', url: 'http://localhost:8788/worlds', reuseExistingServer: true }
  ]
});
