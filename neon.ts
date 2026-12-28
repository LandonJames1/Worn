import { defineConfig } from '@neon/config/v1';

// WORN_TARGET is set by scripts/deploy-api.mjs. Only the branches for automated tests accept localhost.
const isDev = ['dev', 'restore'].includes(process.env.WORN_TARGET ?? '');
const site = 'https://landonjames1.github.io';

export default defineConfig({
  auth: {
    appName: 'Worn',
    allowLocalhost: isDev,
    trustedOrigins: [site],
    emailAndPassword: { enabled: true, disableSignUp: true },
  },
  buckets: { photos: { access: 'private' } },
  functions: {
    api: {
      name: 'Worn API',
      source: './api/index.ts',
      env: {
        APP_ORIGINS: {
          value: isDev ? `${site},http://localhost:4173` : site,
          required: true,
          type: 'config',
        },
      },
    },
  },
});
