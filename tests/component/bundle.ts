import { fileURLToPath } from 'node:url';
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
    },
  });
  const { output } = [built].flat()[0] as Rolldown.RolldownOutput;
  return {
    code: output.flatMap((file) => (file.type === 'chunk' ? [file.code] : [])).join('\n'),
    css: output.flatMap((file) => (file.type === 'asset' ? [String(file.source)] : [])).join('\n'),
  };
}
