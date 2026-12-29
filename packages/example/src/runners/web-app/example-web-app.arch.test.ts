import { describe, expect, test } from 'bun:test';
import { AppGraph } from 'dmg-core/graph';
import { ArchReport } from 'dmg-ui/testing/fixtures';
import { ExampleWebAppArch } from './example-web-app.arch';

// Граф учебного web-приложения: домен, поставщик `dmg-ui` и поставщик
// страничного канала с маршрутами. Что переносят модули на Svelte, React и
// без фреймворка, граф не видит.

describe('ExampleWebAppArch', () => {
  test('arch:check — код 0, итоговые строки без нарушений', () => {
    const report = ArchReport.of(ExampleWebAppArch);

    expect(report.lines).toEqual([
      'arch:check example: нарушений — 0',
      'arch:check: нарушений нет',
    ]);
    expect(report.code).toBe(0);
  });

  test('в графе только приложение web-приложения', () => {
    const ids = new AppGraph(ExampleWebAppArch)
      .build()
      .nodes()
      .map((node) => node.id);

    expect(ids).toContain('exampleWebApp');
    for (const app of ['exampleDialog', 'examplePages']) {
      expect(ids).not.toContain(app);
    }
  });
});
