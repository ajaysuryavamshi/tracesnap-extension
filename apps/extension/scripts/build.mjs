import { build } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'dist');
const schemaSrc = resolve(rootDir, '../../packages/trace-schema/src/index.ts');
const exportSrc = resolve(
  rootDir,
  '../../packages/screenshot-export/src/index.ts',
);

const sharedAlias = {
  '@tracesnap/trace-schema': schemaSrc,
  '@tracesnap/screenshot-export': exportSrc,
};

async function run() {
  console.log('[TraceSnap] Building sidepanel & copying public assets...');
  await build({
    root: rootDir,
    configFile: false,
    publicDir: resolve(rootDir, 'public'),
    resolve: { alias: sharedAlias },
    base: './',
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2022',
      rollupOptions: {
        input: {
          sidepanel: resolve(rootDir, 'sidepanel.html'),
        },
      },
    },
  });

  const singleBundles = [
    {
      name: 'TraceSnapServiceWorker',
      entry: resolve(rootDir, 'src/background/service-worker.ts'),
      fileName: 'service-worker.js',
    },
    {
      name: 'TraceSnapContent',
      entry: resolve(rootDir, 'src/content/content.ts'),
      fileName: 'content.js',
    },
    {
      name: 'TraceSnapPageHook',
      entry: resolve(rootDir, 'src/content/page-hook.ts'),
      fileName: 'page-hook.js',
    },
  ];

  for (const bundle of singleBundles) {
    console.log(`[TraceSnap] Building ${bundle.fileName}...`);
    await build({
      root: rootDir,
      configFile: false,
      publicDir: false,
      resolve: { alias: sharedAlias },
      build: {
        outDir,
        emptyOutDir: false,
        target: 'es2022',
        minify: true,
        lib: {
          entry: bundle.entry,
          name: bundle.name,
          formats: ['iife'],
          fileName: () => bundle.fileName,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    });
  }

  console.log('[TraceSnap] Extension build complete -> apps/extension/dist');
}

run().catch((err) => {
  console.error('[TraceSnap] Build failed:', err);
  process.exit(1);
});
