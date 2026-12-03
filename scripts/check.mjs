// Verificación estática de Little Ledger · Ahorro. Uso: node ahorro/scripts/check.mjs
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
const REQUIRED = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'css/tokens.css',
  'css/app.css',
  'css/components.css',
  'css/print.css',
  'js/app.js',
  'js/nav.js',
  'js/decor.js',
  'js/bank.js',
  'js/views/clasificar.js',
  'css/navidad.css',
  'js/theme.js',
  'css/themes.css',
  'css/motion.css',
  'js/ui.js',
  'js/icons.js',
  'js/format.js',
  'js/store.js',
  'js/plan.js',
  'js/periods.js',
  'js/stats.js',
  'js/photos.js',
  'js/xlsx.js',
  'js/xlsx-write.js',
  'js/importer.js',
  'js/views/inicio.js',
  'js/views/nuevo.js',
  'js/views/movimientos.js',
  'js/views/mov.js',
  'js/views/categoria.js',
  'js/views/goals.js',
  'js/views/goal.js',
  'js/views/plan.js',
  'js/views/mas.js',
  'js/views/cuentas.js',
  'js/views/graficos.js',
  'js/views/categorias.js',
  'js/views/habituales.js',
  'js/views/recordatorios.js',
  'js/views/importar.js',
  'js/views/ajustes.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];
for (const f of REQUIRED) if (!existsSync(join(ROOT, f))) fails.push(`Falta ${f}`);

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(ROOT);

for (const f of files.filter((f) => /\.(m?js)$/.test(f))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { fails.push(`Sintaxis: ${relative(ROOT, f)}: ${String(e.stderr).split('\n')[0]}`); }
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    if (!existsSync(resolve(dirname(f), m[1]))) fails.push(`Import roto en ${relative(ROOT, f)}: ${m[1]}`);
  }
}

try {
  const man = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  for (const i of man.icons || []) if (!existsSync(join(ROOT, i.src))) fails.push(`Icono del manifest no existe: ${i.src}`);
} catch (e) { fails.push(`manifest.webmanifest inválido: ${e.message}`); }

const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
for (const m of sw.matchAll(/['"]\.\/([^'"]+)['"]/g)) {
  if (m[1] && !existsSync(join(ROOT, m[1]))) fails.push(`sw.js cachea un archivo inexistente: ${m[1]}`);
}

if (fails.length) { console.error('CHECK FALLOS'); fails.forEach((f) => console.error('- ' + f)); process.exit(1); }
console.log(`CHECK OK (${files.length} archivos)`);
