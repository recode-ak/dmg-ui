import { describe, expect, test } from 'bun:test';
import { Rule } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { HelpCards } from './help-cards';
import type { HelpCardSpec } from './help-cards.types';
import { ScreenDef } from './screen-def';
import { StoryDef } from './story-def';
import { UiAppDef } from './ui-app-def';
import { UiModuleDef } from './ui-module-def';
import { UiSetDef } from './ui-set-def';

// Карточки справки приложения: модули объявляют их в `help`, порядок —
// модулей набора и ключей модуля; модуля без сторис в приложении нет. Право —
// правило без контекста, вычисляется по субъекту. Ошибка объявления — бросок
// с именем модуля и карточки.

const screen = (name: string) =>
  ScreenDef.define({
    name,
    label: `Экран ${name}`,
    description: 'Экран.',
    reads: [],
    data: v.object({}),
    actions: {},
  });
const Agent = screen('agent');
const AgentLog = screen('agentLog');
const School = screen('school');
const Hidden = screen('hidden');

type Subject = { hasRole(role: 'mentor'): boolean };
const mentor: Subject = { hasRole: () => true };
const student: Subject = { hasRole: () => false };
const isMentor = Rule.hasRole('mentor');

const story = (
  name: string,
  start: typeof Agent,
  screens = [start],
  closed = false,
) =>
  StoryDef.define({
    name,
    label: `Сторис ${name}`,
    description: 'Сторис.',
    callers: ['user'],
    goal: 'чтобы проверить',
    start,
    screens,
    outcomes: {},
    ...(closed ? { access: isMentor } : {}),
  });

type Help = Readonly<Record<string, HelpCardSpec>>;

/** Приложение: `school` раньше `agent`; модуль `hidden` в набор входит, в приложение — нет. */
const appOf = (options: {
  readonly school?: Help;
  readonly agent?: Help;
  readonly hidden?: Help;
  readonly closed?: boolean;
  /** Имя модуля `agent`, если другое. */
  readonly agentName?: string;
  /** Ещё одна сторис без права со стартом на экране агента. */
  readonly second?: boolean;
}) => {
  const schoolStory = story('schoolStory', School);
  const agentStory = story(
    'agentStory',
    Agent,
    [Agent, AgentLog],
    options.closed,
  );
  const openStory = story('openStory', Agent);
  const more = options.second === true ? [openStory] : [];
  const hiddenStory = story('hiddenStory', Hidden);
  const moduleOf = (
    name: string,
    screens: (typeof Agent)[],
    stories: (typeof schoolStory)[],
    help?: Help,
  ) =>
    UiModuleDef.define({
      name,
      label: name,
      description: 'Модуль.',
      screens,
      stories,
      ...(help === undefined ? {} : { help }),
    });
  return UiAppDef.define({
    name: 'app',
    label: 'Приложение',
    description: 'Приложение.',
    set: UiSetDef.define({
      name: 'ui',
      label: 'Набор',
      description: 'Набор.',
      app: ExampleAppDef,
      modules: [
        moduleOf('school', [School], [schoolStory], options.school),
        moduleOf('hidden', [Hidden], [hiddenStory], options.hidden),
        moduleOf(
          options.agentName ?? 'agent',
          [Agent, AgentLog],
          [agentStory, ...more],
          options.agent,
        ),
      ],
    }),
    channel: 'test',
    stories: [agentStory, ...more, schoolStory],
    entries: {
      start: {
        label: 'Старт',
        description: 'Старт.',
        address: School.at({}),
      },
    },
  });
};

const card = (label: string, more: Partial<HelpCardSpec> = {}) => ({
  label,
  text: `Рассказ: ${label}.`,
  ...more,
});

describe('HelpCards: состав', () => {
  test('порядок — модулей набора, затем ключей; модуля без сторис в приложении нет', () => {
    const cards = HelpCards.of(
      appOf({
        agent: { ask: card('Агент') },
        hidden: { gone: card('Чужое') },
        school: { tasks: card('Задачи'), forms: card('Анкеты') },
      }),
    );

    expect(cards.all.map((one) => [one.key, one.label, one.text])).toEqual([
      ['school.tasks', 'Задачи', 'Рассказ: Задачи.'],
      ['school.forms', 'Анкеты', 'Рассказ: Анкеты.'],
      ['agent.ask', 'Агент', 'Рассказ: Агент.'],
    ]);
  });

  test('без объявлений карточек нет; в сериализуемой форме модуля — ключи, без карточек ключа нет', () => {
    const app = appOf({ school: { tasks: card('Задачи') } });

    expect(HelpCards.of(appOf({})).all).toEqual([]);
    expect(app.set.modules[0]!.normalize().help).toEqual(['tasks']);
    expect(app.set.modules[2]!.normalize()).not.toHaveProperty('help');
  });

  test('переход — на экран сторис приложения из другого модуля: подпись и адрес', () => {
    const [one] = HelpCards.of(
      appOf({
        school: {
          agent: card('Агент', {
            open: { label: 'Спросить', address: () => AgentLog.at({}) },
          }),
        },
      }),
    ).all;

    expect(one?.open?.label).toBe('Спросить');
    expect(one?.open?.address.screen).toBe(AgentLog);
  });
});

describe('HelpCards: право', () => {
  const cards = HelpCards.of(
    appOf({
      school: {
        open: card('Всем'),
        closed: card('Ментору', { access: isMentor }),
      },
    }),
  );
  const seen = (subject?: Subject) =>
    cards
      .visible(subject, (error) => {
        throw error;
      })
      .map((one) => one.label);

  test('право есть — видна; нет права или субъекта — нет', () => {
    expect(seen(mentor)).toEqual(['Всем', 'Ментору']);
    expect(seen(student)).toEqual(['Всем']);
    expect(seen()).toEqual(['Всем']);
  });

  test('правило бросило — карточка закрыта, прочие видны, ошибка отдана', () => {
    const boom = new Error('правило сломано');
    const broken = Rule.of<Subject, unknown>({
      name: 'broken',
      label: 'Сломано',
      denyMessage: 'Нет.',
      check: () => {
        throw boom;
      },
    });
    const errors: unknown[] = [];

    const seenCards = HelpCards.of(
      appOf({
        school: {
          bad: card('Сломана', { access: broken }),
          open: card('Всем'),
        },
      }),
    ).visible(mentor, (error) => errors.push(error));

    expect(seenCards.map((one) => one.label)).toEqual(['Всем']);
    expect(errors).toEqual([boom]);
  });

  test('guarded — есть ли карточка с правом', () => {
    expect(cards.guarded()).toBe(true);
    expect(
      HelpCards.of(appOf({ school: { open: card('Всем') } })).guarded(),
    ).toBe(false);
  });

  test('правило, которому нужен контекст, — ошибка типа', () => {
    const manages = Rule.of<Subject, { readonly task: string }>({
      name: 'manages',
      label: 'Ведёт',
      denyMessage: 'Нет.',
      check: (_, { task }) => task !== '',
    });
    // @ts-expect-error контекста у карточки нет
    const wrong: HelpCardSpec = { ...card('Нельзя'), access: manages };

    expect(wrong.label).toBe('Нельзя');
  });
});

describe('HelpCards: ошибка объявления — бросок с модулем и карточкой', () => {
  const make =
    (one: HelpCardSpec, closed = false) =>
    () =>
      HelpCards.of(appOf({ school: { one }, closed }));
  const toAgent = { label: 'Спросить', address: () => Agent.at({}) };

  test.each([
    ['пустой текст', card('Пусто', { text: ' \n' }), /school.*one.*текст/],
    ['пустое название', card(' '), /school.*one.*названи/],
    [
      'пустая подпись перехода',
      card('Пусто', { open: { ...toAgent, label: '' } }),
      /school.*one.*подпись/,
    ],
    [
      'экран вне приложения',
      card('Мимо', { open: { label: 'Туда', address: () => Hidden.at({}) } }),
      /school.*one.*hidden/,
    ],
    [
      'адрес не собрался',
      card('Мимо', {
        open: {
          label: 'Туда',
          address: () => {
            throw new Error('плохой адрес');
          },
        },
      }),
      /school.*one.*плохой адрес/,
    ],
  ])('%s', (_, one, message) => {
    expect(make(one)).toThrow(message);
  });

  test('повтор ключа — два модуля с одним именем: бросок с ключом', () => {
    expect(() =>
      HelpCards.of(
        appOf({
          school: { one: card('Раз') },
          agent: { one: card('Два') },
          agentName: 'school',
        }),
      ),
    ).toThrow(/school\.one.*дважды/);
  });

  test('экран открывают две сторис, право — у одной: права карточке не нужно', () => {
    const open = card('Агент', { open: toAgent });

    expect(() =>
      HelpCards.of(
        appOf({ school: { one: open }, closed: true, second: true }),
      ),
    ).not.toThrow();
  });

  test('переход на старт сторис с правом: без права у карточки — бросок, с правом — нет', () => {
    expect(make(card('Агент', { open: toAgent }), true)).toThrow(
      /school.*one.*access/,
    );
    expect(
      make(card('Агент', { open: toAgent, access: isMentor }), true),
    ).not.toThrow();
    expect(make(card('Агент', { open: toAgent }))).not.toThrow();
  });
});
