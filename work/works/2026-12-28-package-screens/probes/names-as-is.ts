// bun work/works/2026-12-28-package-screens/probes/names-as-is.ts <каталог src пакета> — виды файлов без пары в своей папке
import { readdirSync } from 'node:fs';

const root = process.argv[2] ?? '';
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
  (f) => f.endsWith('.ts'),
);
const set = new Set(files);
const PAIRS: Record<string, string[]> = {
  scode: ['screen'],
  ncode: ['notification'],
  pcode: ['plug'],
  view: ['screen', 'notification'],
};
for (const f of files.sort()) {
  const m = /^(.*\/)?([^/.]+)\.([^/]+)\.ts$/.exec(f);
  if (m === null) continue;
  const [, dir = '', name = '', suffix = ''] = m;
  const pairs = PAIRS[suffix];
  if (pairs && !pairs.some((p) => set.has(`${dir}${name}.${p}.ts`)))
    console.log('без пары:', f);
  if (suffix === 'story' && dir !== `${name}/`)
    console.log('сторис не в своей папке:', f);
  if (dir === '' && !/test|fixture|types/.test(suffix))
    console.log('в корне:', f);
  if (
    suffix.endsWith('test') &&
    !set.has(`${dir}${name}.ts`) &&
    !set.has(`${dir}${name}.${suffix.replace(/\.?test$/, '')}.ts`)
  )
    console.log('тест без файла рядом:', f);
}
