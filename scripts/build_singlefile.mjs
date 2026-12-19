import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(rootDir, 'dist-single-tmp');
const outDir = path.join(rootDir, 'dist-single');
const dataPath = path.join(rootDir, 'public', 'data', 'metro-data.json');

fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await build({
  root: rootDir,
  configFile: false,
  base: './',
  logLevel: 'warn',
  build: {
    outDir: tmpDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

let html = fs.readFileSync(path.join(tmpDir, 'index.html'), 'utf-8');
const assetsDir = path.join(tmpDir, 'assets');
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];

const cssFile = assetFiles.find((f) => f.endsWith('.css'));
const jsFile = assetFiles.find((f) => f.endsWith('.js'));
const metroDataRaw = fs.readFileSync(dataPath, 'utf-8').trim();
const fareMatrixPath = path.join(rootDir, 'public', 'data', 'fare-matrix.bin');
const fareMatrixB64 = fs.existsSync(fareMatrixPath)
  ? fs.readFileSync(fareMatrixPath).toString('base64')
  : '';

if (!cssFile || !jsFile) {
  throw new Error('Missing singlefile build assets: ' + JSON.stringify(assetFiles));
}

const cssCode = fs.readFileSync(path.join(assetsDir, cssFile), 'utf-8');
const jsCode = fs.readFileSync(path.join(assetsDir, jsFile), 'utf-8');

const safeInlineJs = (s) => s.replace(/<\/script>/gi, '<\\/script>');

// 移除外链 css / script 标签并内联
html = html.replace(/<link[^>]+rel="stylesheet"[^>]*>/gi, '');
html = html.replace(/<script[^>]+type="module"[^>]*src="[^"]+"[^>]*><\/script>/gi, '');

html = html.replace('</head>', `<style>\n${cssCode}\n</style>\n</head>`);
html = html.replace(
  '</body>',
  `<script>window.__METRO_DATA__ = ${safeInlineJs(metroDataRaw)};${
    fareMatrixB64 ? `window.__FARE_MATRIX_B64__ = "${fareMatrixB64}";` : ''
  }</script>\n<script type="module">\n${safeInlineJs(
    jsCode
  )}\n</script>\n</body>`
);

const outFile = path.join(outDir, 'index.html');
fs.writeFileSync(outFile, html, 'utf-8');
fs.rmSync(tmpDir, { recursive: true, force: true });

const rawBytes = Buffer.byteLength(html, 'utf-8');
const gzBytes = zlib.gzipSync(html).length;
console.log(`Built single-file HTML: ${outFile}`);
console.log(`Size: ${(rawBytes / 1024).toFixed(1)} KB raw / ${(gzBytes / 1024).toFixed(1)} KB gzip`);
