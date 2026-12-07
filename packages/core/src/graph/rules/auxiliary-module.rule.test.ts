import { describe, expect, test } from 'bun:test';
import { realpathSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { ArchReport, UiScene, UiSetScene } from '../../../testing/ui-arch';

// Меню menu модуля tasks — корневая сторис набора: её связи UI-37 не считает,
// поэтому источник — сторис, в которую ведёт меню.

const person = UiScene.screen('person');
const view = UiScene.story('view', [person]);

/** В people ведёт только tasks: menu → plan → view. */
function oneSource(): UiSetScene {
  const plan = UiScene.story('plan', [UiScene.screen('planned')], {
    leads: () => [view],
  });
  const menu = UiScene.story('menu', [UiScene.screen('hub')], {
    leads: () => [plan],
  });
  return new UiSetScene({
    modules: {
      tasks: {
        screens: [...menu.screens, ...plan.screens],
        stories: [menu, plan],
      },
      people: { screens: [person], stories: [view] },
    },
  });
}

/** В people ведут tasks и reports. */
function twoSources(): UiSetScene {
  const plan = UiScene.story('plan', [UiScene.screen('planned')], {
    leads: () => [view],
  });
  const digest = UiScene.story('digest', [UiScene.screen('totals')], {
    leads: () => [view],
  });
  const menu = UiScene.story('menu', [UiScene.screen('hub')], {
    leads: () => [plan, digest],
  });
  return new UiSetScene({
    modules: {
      tasks: {
        screens: [...menu.screens, ...plan.screens],
        stories: [menu, plan],
      },
      reports: { screens: [...digest.screens], stories: [digest] },
      people: { screens: [person], stories: [view] },
    },
  });
}

/** Модуль people без сторис: в него не ведёт ни один модуль. */
function noSource(): UiSetScene {
  const menu = UiScene.story('menu', [UiScene.screen('hub')]);
  return new UiSetScene({
    modules: {
      tasks: { screens: [...menu.screens], stories: [menu] },
      people: { screens: [person] },
    },
  });
}

describe('UI-37: во вспомогательный модуль ведут не меньше двух модулей', () => {
  test('R37-1 в модуль ведёт один модуль — строка с именем источника', () => {
    expect(oneSource().report().rule('UI-37')).toEqual([
      'UI-37: модуль miniUi/people: вспомогательный, в него ведёт только miniUi/tasks — сторис у единственного пользователя',
    ]);
  });

  test('R37-2 ведут два модуля — без строки', () => {
    expect(twoSources().report().rule('UI-37')).toEqual([]);
  });

  test('R37-3 модуль без сторис — строка «не ведёт ни один модуль»', () => {
    expect(noSource().report().rule('UI-37')).toEqual([
      'UI-37: модуль miniUi/people: вспомогательный, в него не ведёт ни один модуль',
    ]);
  });
});

// Реестр долга кода — во временном каталоге; корень путей реестра — каталог
// сцены (`ArchApp.project` обязан лежать внутри корня), путь реестра — от него.
describe('UI-37: отступление записью долга по узлу модуля', () => {
  const temp = useTempDir('dmg-ui-aux-debt-');

  /** Отчёт сцены с реестром из одной записи `C-DEBT-1`: Узел `miniUi/people`, Правило UI-37. */
  function reportWithDebt(scene: UiSetScene): ArchReport {
    const dir = realpathSync(temp().path);
    const file = join(dir, 'code.md');
    writeFileSync(
      file,
      [
        '# Долг кода',
        '**Последний выданный ID:** `C-DEBT-1`',
        [
          '### C-DEBT-1: модуль people — единственный пользователь',
          '- **Узел:** `miniUi/people` — вход только из tasks',
          '- **Правило:** `UI-37`',
          '- **Причина:** модуль общий по природе, второй пользователь известен.',
          '- **Триггер:** второй модуль ведёт в people.',
        ].join('\n'),
      ].join('\n\n'),
    );
    const app = scene.arch();
    return ArchReport.of({
      ...app,
      debt: {
        root: app.project,
        code: relative(app.project, file),
        idPrefix: 'C-DEBT',
      },
    });
  }

  test('R37-4 один источник и запись Узел + Правило UI-37 — нарушение снято, ARC-12 нет', () => {
    const report = reportWithDebt(oneSource());

    expect([...report.rule('UI-37'), ...report.rule('ARC-12')]).toEqual([]);
  });

  test('R37-5 появился второй источник — ARC-12 «не нашло нарушения»: запись закрывается', () => {
    const report = reportWithDebt(twoSources());

    expect([...report.rule('UI-37'), ...report.rule('ARC-12')]).toEqual([
      'ARC-12: C-DEBT-1: отступление UI-37 не нашло нарушения (`miniUi/people`) — сними узел или закрой запись',
    ]);
  });

  test('R37-6 в модуль не ведёт ни один модуль — запись не снимает: нарушение без узла', () => {
    const report = reportWithDebt(noSource());

    expect([...report.rule('UI-37'), ...report.rule('ARC-12')]).toEqual([
      'UI-37: модуль miniUi/people: вспомогательный, в него не ведёт ни один модуль',
      'ARC-12: C-DEBT-1: отступление UI-37 не нашло нарушения (`miniUi/people`) — сними узел или закрой запись',
    ]);
  });
});
