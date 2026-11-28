import { defineConfig,devices } from '@playwright/test';
export default defineConfig({
  testDir:'./e2e',fullyParallel:true,workers:2,timeout:45000,retries:process.env.CI?1:0,
  use:{baseURL:'http://127.0.0.1:4173',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'iphone-webkit',use:{...devices['iPhone 13'],browserName:'webkit'}},{name:'desktop-chromium',use:{...devices['Desktop Chrome'],browserName:'chromium'},testIgnore:process.env.CI?'**/*':undefined}],
  webServer:{command:'npm run preview -- --port 4173',url:'http://127.0.0.1:4173',reuseExistingServer:!process.env.CI,timeout:30000},
});
