import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { build, type Rolldown } from 'vite';

/** Bundles a file of this folder that runs in the browser; a page then has what it exports as `stage`. */
export async function bundleStage(file: string) {
  const built = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL(file, import.meta.url)),
        name: 'stage',
        formats: ['iife'],
        fileName: 'stage',
      },
      rolldownOptions: { output: { assetFileNames: 'stage/[name][extname]' } },
    },
  });
  const { output } = [built].flat()[0] as Rolldown.RolldownOutput;
  const assets = output.flatMap((file) => (file.type === 'asset' ? [file] : []));
  const isStyle = ({ fileName }: { fileName: string }) => fileName.endsWith('.css');
  return {
    code: output.flatMap((file) => (file.type === 'chunk' ? [file.code] : [])).join('\n'),
    css: assets.filter(isStyle).map(({ source }) => String(source)).join('\n'),
    /** The files imported with `?url&no-inline`, by the path that the stage asks for, such as `/stage/aosta.webp`. */
    files: new Map(assets.filter((file) => !isStyle(file)).map(({ fileName, source }) => [`/${fileName}`, Buffer.from(source)])),
  };
}

/**
 * Opens a page of the site without its program and adds a bundled stage to it. `path` is such as
 * `/it/mer-de-nuages/#1500`.
 */
export async function openStage(page: Page, path: string, { code, css }: { code: string; css: string }) {
  // On the context, whose routes come after those of the page. The page in every language.
  await page.context().route(`**/${path.split('/')[2]}/`, async (route) => {
    const response = await route.fetch();
    // The program of the page would show all parts and load the same files.
    const body = (await response.text()).replace(/<astro-island[^]*<\/astro-island>/, '');
    await route.fulfill({ response, body });
  });
  // Another part after `#` alone would not load the page again.
  await page.goto('about:blank');
  await page.goto(path);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: code });
}
