import preact from '@astrojs/preact';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://histoire.vda.it',
  integrations: [preact()],
  build: {
    // Keeps `/it/404.html`, the name that Cloudflare looks for, instead of `/it/404/index.html`.
    format: 'preserve',
  },
});
