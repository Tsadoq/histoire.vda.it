import preact from '@astrojs/preact';
import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://histoire.vda.it',
  integrations: [preact()],
  fonts: [
    {
      name: 'Geologica',
      cssVariable: '--font-geologica',
      provider: fontProviders.local(),
      fallbacks: ['system-ui'],
      options: {
        // Written by `npm run data`.
        variants: [{ src: ['./public/data/geologica.woff2'] }],
      },
    },
  ],
  build: {
    // Keeps `/it/404.html`, the name that Cloudflare looks for, instead of `/it/404/index.html`.
    format: 'preserve',
  },
  vite: {
    build: {
      // The build adds the `-webkit-` form of properties that these versions need; without a target it adds none.
      cssTarget: ['safari16.4', 'ios16.4'],
      // The licences of the packages in the built code, which ask to go with it. The credits page links to the file.
      license: { fileName: 'licences.txt' },
    },
  },
});
