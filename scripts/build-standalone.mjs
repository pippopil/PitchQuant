import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build as viteBuild } from 'vite';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distStandaloneDir = path.join(rootDir, 'dist-standalone');

async function buildStandaloneHtml() {
  await viteBuild({
    configFile: path.join(rootDir, 'vite.standalone.config.ts'),
  });

  const assetsDir = path.join(distStandaloneDir, 'assets');
  const assetFiles = fs.readdirSync(assetsDir);
  const jsFile = assetFiles.find((f) => f.endsWith('.js'));
  const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));

  if (!jsFile) {
    throw new Error('Standalone JS bundle not found in dist-standalone/assets');
  }

  let jsCode = fs.readFileSync(path.join(assetsDir, jsFile), 'utf8');
  // Ensure classic script safety even if Vite emitted ESM syntax
  const transformed = await esbuild.transform(jsCode, {
    format: 'iife',
    minify: true,
    target: ['es2020'],
  });
  jsCode = transformed.code.replace(/<\/script>/gi, '<\\/script>');

  const cssCode = cssFiles
    .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8'))
    .join('\n')
    .replace(/<\/style>/gi, '<\\/style>');

  let html = fs.readFileSync(path.join(distStandaloneDir, 'index.html'), 'utf8');

  // Remove external script/stylesheet/local icon links that won't exist in a single-file bundle
  html = html
    .replace(/<script[^>]*type="module"[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link[^>]*rel="stylesheet"[^>]*href="[^"]*\/assets\/[^"]*"[^>]*>/gi, '')
    .replace(/<link[^>]*rel="(?:apple-touch-icon|icon)"[^>]*href="\/[^"]*"[^>]*>/gi, '');

  // Embed inline CSS in <head> and inline classic IIFE JS before </body>
  // Use function replacers so $&, $', $` inside minified JS never corrupt the output
  html = html.replace('</head>', () => `<style>\n${cssCode}\n</style>\n</head>`);
  html = html.replace('</body>', () => `<script>\n${jsCode}\n</script>\n</body>`);

  const rootOut = path.join(rootDir, 'pitchquant-standalone.html');
  const publicOut = path.join(rootDir, 'public', 'pitchquant-standalone.html');
  fs.mkdirSync(path.dirname(publicOut), { recursive: true });

  fs.writeFileSync(rootOut, html, 'utf8');
  fs.writeFileSync(publicOut, html, 'utf8');

  fs.rmSync(distStandaloneDir, { recursive: true, force: true });

  const sizeKb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
  console.log(`Built standalone single-file HTML: ${rootOut} (${sizeKb} KB)`);
}

buildStandaloneHtml().catch((err) => {
  console.error(err);
  process.exit(1);
});
