// bun work/works/2026-12-28-package-screens/probes/module-names.ts <корень пакета> — NM-01 раскладки «модуль одной папкой» на настоящем пакете
import { UiFileNames } from 'dmg-ui/testing';

const root = process.argv[2] ?? '';
const files = await Promise.all(
  [...new Bun.Glob('src/**/*.ts').scanSync(root)].sort().map(async (path) => ({
    path,
    text: await Bun.file(`${root}/${path}`).text(),
  })),
);
const found = new UiFileNames({ module: 'src' }).check(files);
console.log(`файлов ${files.length}, нарушений ${found.length}`);
for (const { file, line, text } of found) {
  console.log(`${file}:${line} ${text}`);
}
