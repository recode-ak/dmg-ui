import type { LaunchSheet } from 'dmg-core/gen';
import { DMG_UI } from './dmg-ui.const';

/**
 * Шаги слоя UI в описании продукта — имена из дополнения процесса пакета:
 * тем же именем шаг называют пометка «Заполнить» заготовки и отчёт
 * `dmg-core launch --check product`.
 */
export const LAUNCH_STEPS = {
  channels: 'Каналы',
  voice: 'Голос',
} as const;

/** Шаг ядра, на котором ставятся листы без вопросов человеку */
const SCAFFOLD = 'Каркас';

/** Раздел дополнения, в котором названы листы продукта */
const KNOWLEDGE = 'Знания проекта';

/** Лист принципов пути от каталога заготовки — в пакете `owner` */
const principles = (owner: string) =>
  `../../node_modules/${owner}/docs/product/path-principles.md`;

/**
 * Листы-заготовки слоя UI для `dmg-core launch` (экспорт `launch` входа
 * `dmg-ui/dmg-core`). Листы своих шагов — часть `product` (описание продукта,
 * D-144 ядра); лист шага ядра «Каркас» — без части: часть шага.
 *
 * `path-principles` — дополнение продукта к принципам пути: для кого каждый канал продукта и какой главный, а пока в состоянии
 * проекта нет приложений UI — и сами каналы (шаг «Каналы»); названо в
 * оглавлении контура продукта. «Основа» — ближайший пакет с листом на том же
 * пути (`{{base}}`), раздел дополняет принцип листа этого пакета.
 * `voice-supplement` — дополнение продукта к листу специалиста voice: ставится
 * каркасом, строки «Знаний проекта» приходят от листа голоса (`links` листа
 * `voice`) и листа ценностей ядра (`mentions`). `voice` — лист голоса продукта
 * по форме `docs/product/product-voice.md` (шаг «Голос», можно позже).
 */
export const LAUNCH_SHEETS: readonly LaunchSheet[] = [
  {
    name: 'path-principles',
    item: 'channels',
    path: 'docs/product/path-principles.md',
    step: LAUNCH_STEPS.channels,
    part: 'product',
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

> **Заполнить:** для кого каждый канал продукта и какой главный; пока приложений UI в состоянии проекта нет — и сами каналы: беседа, страница — шаг «${LAUNCH_STEPS.channels}» описания продукта
`,
  },
  {
    name: 'voice-supplement',
    item: 'voice',
    path: 'docs/product/people/voice.md',
    step: SCAFFOLD,
    required: true,
    risk: 'voice не находит голоса и ценностей продукта: тексты сверить не с чем',
    links: [
      {
        in: 'people-index',
        line: '- [voice]({{sheet:voice-supplement}}) — слушаешь, как продукт говорит с человеком: голос и ценности продукта',
      },
    ],
    mentions: [
      {
        sheet: 'values',
        under: KNOWLEDGE,
        line: '- [Ценности]({{sheet:values}}) — всегда: с чем текст не должен спорить',
      },
    ],
    content: `# voice — дополнение {{name}}

**Основа:** [voice](../../../node_modules/{{base}}/docs/product/people/voice.md)

## ${KNOWLEDGE}
`,
  },
  {
    name: 'voice',
    item: 'voice',
    path: 'docs/product/about/voice.md',
    step: LAUNCH_STEPS.voice,
    part: 'product',
    required: false,
    risk: 'тон выбирается вопросом в каждой работе с текстами: голос продукта не записан и не накапливается',
    links: [
      {
        in: 'voice-supplement',
        under: KNOWLEDGE,
        line: '- [Голос продукта]({{sheet:voice}}) — всегда: голос продукта',
      },
    ],
    content: `# Голос {{name}}

**Назначение:** как {{name}} говорит с людьми: кто говорит, правила и образцы «как плохо / как хорошо». Форма — \`node_modules/${DMG_UI}/docs/product/product-voice.md\`; меняет лист владелец продукта.

---

## Кто говорит

> **Заполнить:** кто обращается к человеку от имени продукта — человек, служба или безлично; обращение и манера — шаг «${LAUNCH_STEPS.voice}» описания продукта

## Правила

> **Заполнить:** чего продукт не скажет никогда и как говорит всегда — по одному правилу на строку — шаг «${LAUNCH_STEPS.voice}» описания продукта

## Образцы

> **Заполнить:** один-два текста «как плохо / как хорошо» по своим ситуациям — шаг «${LAUNCH_STEPS.voice}» описания продукта
`,
  },
];
