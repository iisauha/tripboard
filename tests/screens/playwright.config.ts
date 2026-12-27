import { defineConfig } from '@playwright/test'

// Runs the built app against a pretend database (fake.ts). Run `npm run build` first.
// Nothing here reaches the real project, and every trip in it is made up.
export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'line',
  use: {
    baseURL: 'http://localhost:4173/tripboard/',
    contextOptions: { reducedMotion: 'reduce' },
    serviceWorkers: 'block', locale: 'en-US', timezoneId: 'America/New_York',
  },
  projects: [
    { name: 'phone', use: { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true } },
    { name: 'laptop', use: { viewport: { width: 1280, height: 720 } } },
  ],
  webServer: { command: 'npx vite preview --port 4173 --strictPort', cwd: '../..', url: 'http://localhost:4173/tripboard/', reuseExistingServer: !process.env.CI },
})
