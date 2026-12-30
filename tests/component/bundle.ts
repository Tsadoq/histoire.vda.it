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
