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

/** Лист принципов пути от каталога заготовки — в пакете `owner` */
const principles = (owner: string) =>
  `../../node_modules/${owner}/docs/product/path-principles.md`;

/**
 * Листы-заготовки слоя UI для `dmg-core launch` (экспорт `launch` входа
 * `dmg-ui/dmg-core`). `path-principles` — дополнение продукта к принципам
 * пути: для кого каждый канал продукта и какой главный, а пока в состоянии
 * проекта нет приложений UI — и сами каналы (шаг «Каналы»); названо в
 * оглавлении контура продукта. «Основа» — ближайший пакет с листом на том же
 * пути (`{{base}}`), раздел дополняет принцип листа этого пакета.
 */
export const LAUNCH_SHEETS: readonly LaunchSheet[] = [
  {
    name: 'path-principles',
    item: 'channels',
    path: 'docs/product/path-principles.md',
    step: LAUNCH_STEPS.channels,
    required: true,
    risk: 'ux, ui и tester не знают, для кого каждый канал продукта и какой главный, а пока приложений UI нет — и в каких каналах он живёт',
    links: [
      {
        in: 'contour',
        line: '- [Принципы пути]({{sheet:path-principles}}) — ведёшь путь человека или экран: каналы продукта и свои принципы пути',
      },
    ],
    content: `# Принципы пути — дополнение {{name}}

**Основа:** [принципы пути](${principles('{{base}}')})

## Дополнительно к [«Путь один на все каналы»](${principles(DMG_UI)}#путь-один-на-все-каналы)

> **Заполнить:** для кого каждый канал продукта и какой главный; пока приложений UI в состоянии проекта нет — и сами каналы: беседа, страница — шаг «${LAUNCH_STEPS.channels}» листа запуска
`,
  },
];
