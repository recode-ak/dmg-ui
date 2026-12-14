import type { LaunchSheet } from 'dmg-core/gen';
import { DMG_UI } from './dmg-ui.const';

/**
 * Шаги слоя UI в листе запуска продукта — имена из дополнения
 * `docs/product/processes/launch.md` пакета: тем же именем шаг называют
 * пометка «Заполнить» заготовки и отчёт `dmg-core launch --check`.
 */
export const LAUNCH_STEPS = {
  channels: 'Каналы',
} as const;

/** Лист принципов пути пакета — основа заготовки-дополнения продукта */
const PRINCIPLES = `../../node_modules/${DMG_UI}/docs/product/path-principles.md`;

/**
 * Листы-заготовки слоя UI для `dmg-core launch` (экспорт `launch` входа
 * `dmg-ui/dmg-core`). `path-principles` — дополнение продукта к принципам
 * пути: в каких каналах живёт продукт, для кого каждый и какой главный
 * (шаг «Каналы»); названо в оглавлении контура продукта.
 */
export const LAUNCH_SHEETS: readonly LaunchSheet[] = [
  {
    name: 'path-principles',
    item: 'channels',
    path: 'docs/product/path-principles.md',
    step: LAUNCH_STEPS.channels,
    required: true,
    risk: 'ux не знает, в каких каналах живёт продукт и по принципам какого канала проходить путь',
    links: [
      {
        in: 'contour',
        line: '- [Принципы пути]({{sheet:path-principles}}) — ведёшь путь человека или экран: каналы продукта и свои принципы пути',
      },
    ],
    content: `# Принципы пути — дополнение {{name}}

**Основа:** [принципы пути](${PRINCIPLES})

## Дополнительно к [«Путь один на все каналы»](${PRINCIPLES}#путь-один-на-все-каналы)

> **Заполнить:** в каких каналах живёт продукт (беседа, страница), для кого каждый и какой главный — шаг «${LAUNCH_STEPS.channels}» листа запуска
`,
  },
];
