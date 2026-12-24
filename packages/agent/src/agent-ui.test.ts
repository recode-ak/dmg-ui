import { describe, expect, test } from 'bun:test';
import { type AnyAppDef, AppDef, toJsonSchema } from 'dmg-core';
import { AgentManifest } from 'dmg-core/agent';
import { AgentExampleAppDef } from 'dmg-core/testing/example-agent';
import { UiAppDef, UiSetDef } from 'dmg-ui';
import {
  FinishTasksStoryDef,
  OWNER,
  PlanTasksStoryDef,
  ProfileUiModuleDef,
  TaskListScreenDef,
  TodoUiModuleDef,
  UserCardScreenDef,
  UsersUiModuleDef,
  ViewUserStoryDef,
} from 'dmg-ui/example';
import { ArchReport, UiScene } from 'dmg-ui/testing/fixtures';
import {
  AgentExampleUi,
  TwoPlacesManifest,
  twoPlaces,
} from '../testing/agent-ui.fixture';
import { AgentUi } from './agent-ui';
import { AGENT_TEXTS } from './agent-ui.const';
import type { AgentTexts } from './agent-ui.types';

// Объявление разговора: что получает продукт и что отвергают типы и граф.

const NoPlaces = AgentManifest.define({ operations: [] });

const tasksPlace = () => ({
  label: 'Мои задачи',
  story: () => PlanTasksStoryDef,
  address: () => TaskListScreenDef.at({ page: 0 }),
});

/** Проверки графа приложения с агентом; `app` — приложение домена набора. */
const reportOf = (ui: AgentUi, app: AnyAppDef = AgentExampleAppDef) => {
  const set = UiSetDef.define({
    name: 'agentUi',
    label: 'UI приложения с агентом',
    description: 'Учебные модули и агент.',
    app,
    modules: [TodoUiModuleDef, UsersUiModuleDef, ProfileUiModuleDef, ui.module],
  });
  const uiApp = UiAppDef.define({
    name: 'agentChat',
    label: 'Приложение с агентом',
    description: 'Сторис задач, карточка и агент.',
    set,
    channel: 'stub-channel',
    stories: [
      PlanTasksStoryDef,
      FinishTasksStoryDef,
      ViewUserStoryDef,
      ui.story,
    ],
    entries: {
      start: {
        label: 'Мои задачи',
        description: 'Список задач.',
        address: TaskListScreenDef.at({ page: 0 }),
      },
      card: {
        label: 'Моя карточка',
        description: 'Карточка учётной записи.',
        address: UserCardScreenDef.at({ userId: OWNER }),
      },
      agent: ui.entry,
    },
  });
  return ArchReport.of(UiScene.appOf(set, [uiApp]));
};

/** Строки всех правил UI. */
const uiLines = (report: ArchReport) =>
  report.lines.filter((line) => line.startsWith('UI-'));

describe('AgentUi: что объявлено', () => {
  test('модуль агента поставляет пакет', () => {
    const { module, screen, story } = AgentExampleUi;

    expect(module.normalize()).toMatchObject({
      name: 'agent',
      label: 'Агент',
      screens: [screen.name],
      stories: ['askAgent'],
    });
    expect(module.suppliedBy).toBe('dmg-ui');
    expect(story.normalize()).toMatchObject({
      label: 'Спросить агента',
      callers: ['user'],
      goal: 'чтобы узнать о своём деле своими словами',
      outcomes: [{ name: 'finished', after: 'home' }],
    });
  });

  test('вход — новый разговор с текстом', () => {
    expect(AgentExampleUi.entry).toMatchObject({
      label: 'Спросить агента',
      text: true,
    });
    expect(AgentExampleUi.entry.address.screen).toBe(AgentExampleUi.screen);
    expect(AgentExampleUi.entry.address.params).toEqual({ fresh: true });
  });

  test('сторис ведёт в сторис мест, повтор — один раз', () => {
    const ui = AgentUi.define({
      agent: TwoPlacesManifest,
      places: { tasks: tasksPlace(), people: tasksPlace() },
    });

    expect(ui.story.leads()).toEqual([PlanTasksStoryDef]);
    expect(AgentExampleUi.story.leads()).toEqual([
      PlanTasksStoryDef,
      ViewUserStoryDef,
    ]);
  });

  test('пример на каждое, что показывает экран, и каждый назван', () => {
    const examples = Object.values(AgentExampleUi.screen.examples);
    const shown = examples.map(
      (example) => (example.data as { readonly say: string }).say,
    );

    expect(shown).toEqual([
      'invitation',
      'answer',
      'dayLimit',
      'monthLimit',
      'failed',
      'paused',
      'paused',
      'changed',
    ]);
    for (const { label } of examples) expect(label).toMatch(/\S/);
  });

  test('примеры пределов и перерыва несут срок', () => {
    const { monthLimit, paused, pausedAgain } = AgentExampleUi.screen.examples;

    expect([monthLimit, paused, pausedAgain].map((e) => e?.data)).toStrictEqual(
      [
        { say: 'monthLimit', until: expect.any(Number) },
        { say: 'paused', until: expect.any(Number) },
        { say: 'paused', until: expect.any(Number), again: true },
      ],
    );
  });

  test('пример ответа показывает кнопку первого места, без мест — без неё', () => {
    const answerOf = (ui: AgentUi) => ui.screen.examples.answer?.data;
    const plain = AgentUi.define({ agent: NoPlaces, places: {} });

    expect(answerOf(AgentExampleUi)).toStrictEqual({
      say: 'answer',
      answer: { text: 'За ноябрь — двенадцать задач.', place: 'tasks' },
    });
    expect(answerOf(plain)).toStrictEqual({
      say: 'answer',
      answer: { text: 'За ноябрь — двенадцать задач.' },
    });
  });

  test('месячный предел описан словами о месяце', () => {
    const json = JSON.stringify(toJsonSchema(AgentExampleUi.screen.data));

    expect(json).toContain('Вопросы на этот месяц кончились');
  });

  test('описание без мест — действия только спросить и выйти', () => {
    const ui = AgentUi.define({ agent: NoPlaces, places: {} });

    expect(Object.keys(ui.screen.actions)).toEqual(['ask', 'finish']);
    expect(ui.story.leads()).toEqual([]);
    expect(uiLines(reportOf(ui))).toEqual([]);
  });

  test('места — кнопки с подписью места между «Спросить» и «Выйти»', () => {
    const { actions } = AgentExampleUi.screen;

    expect(
      Object.values(actions).map(({ name, label }) => [name, label]),
    ).toEqual([
      ['ask', 'Спросить'],
      ['toTasks', 'Мои задачи'],
      ['toPeople', 'Моя карточка'],
      ['finish', 'Выйти'],
    ]);
  });

  test('поле вопроса — «Вопрос», личное', () => {
    const [field] = Object.values(
      AgentExampleUi.screen.actions.ask?.input?.entries ?? {},
    );
    const json = JSON.stringify(AgentExampleUi.screen.actions.ask?.normalize());

    expect(field).toBeDefined();
    expect(json).toContain('"title":"Вопрос"');
    expect(json).toContain('"sensitive":true');
  });
});

describe('AgentUi: тексты продукта', () => {
  const defineWith = (texts: Partial<AgentTexts>) =>
    AgentUi.define({ agent: NoPlaces, places: {}, texts });

  test('undefined не стирает умолчание', () => {
    const ui = defineWith({ failed: undefined, invitation: 'Спроси.' });

    expect(ui.texts).toEqual({ ...AGENT_TEXTS, invitation: 'Спроси.' });
  });

  test.each([
    ['invitation', ''],
    ['failed', '  '],
    ['changed', '\n'],
  ] as const)('пустой %s — отказ с именем текста', (name, text) => {
    expect(() => defineWith({ [name]: text })).toThrow(
      `AgentUi: пустой текст ${name}`,
    );
  });
});

describe('AgentUi: тексты функциями', () => {
  const defineWith = (texts: Partial<AgentTexts>) =>
    AgentUi.define({ agent: NoPlaces, places: {}, texts });

  test.each(['monthLimit', 'pausedAgain'] as const)(
    '%s вернула пустое или не строку — отказ с именем текста',
    (name) => {
      for (const given of ['', '  ', undefined, 5]) {
        const text = () => given as string;

        expect(() => defineWith({ [name]: text })).toThrow(
          `AgentUi: пустой текст ${name}`,
        );
      }
    },
  );

  test.each(['monthLimit', 'pausedAgain'] as const)(
    '%s бросает — отказ с именем текста и причиной',
    (name) => {
      const cause = new Error('нет перевода');
      const text = () => {
        throw cause;
      };

      expect(() => defineWith({ [name]: text })).toThrow(
        expect.objectContaining({
          message: `AgentUi: текст ${name} бросает`,
          cause,
        }),
      );
    },
  );

  test('функция пробуется на сроке того вида, что придёт с экрана', () => {
    const given: string[] = [];
    const seen = (word: string) => {
      given.push(word);
      return word;
    };

    defineWith({ monthLimit: seen, pausedAgain: seen });

    expect(given).toEqual(['с 1 января', '19:05']);
  });
});

describe('AgentUi: неверное объявление', () => {
  test('лишнее место через переменную — отказ с его именем', () => {
    const places = { ...twoPlaces(), stray: tasksPlace() };

    expect(() => AgentUi.define({ agent: TwoPlacesManifest, places })).toThrow(
      'AgentUi: места не по описанию агента — лишние: stray',
    );
  });

  test('недостающее место в обход типа — отказ с его именем', () => {
    const places = { tasks: tasksPlace() } as unknown as ReturnType<
      typeof twoPlaces
    >;

    expect(() => AgentUi.define({ agent: TwoPlacesManifest, places })).toThrow(
      'AgentUi: места не по описанию агента — недостающие: people',
    );
  });

  test('и лишние, и недостающие — оба списка', () => {
    const places = {
      tasks: tasksPlace(),
      stray: tasksPlace(),
    } as unknown as ReturnType<typeof twoPlaces>;

    expect(() => AgentUi.define({ agent: TwoPlacesManifest, places })).toThrow(
      'лишние: stray; недостающие: people',
    );
  });

  test('места расходятся с описанием — ошибка типа', () => {
    const wrong = () => {
      AgentUi.define({
        agent: TwoPlacesManifest,
        // @ts-expect-error: у описания два места, `people` не объявлено
        places: { tasks: tasksPlace() },
      });
      AgentUi.define({
        agent: TwoPlacesManifest,
        // @ts-expect-error: места `stray` в описании нет
        places: { ...twoPlaces(), stray: tasksPlace() },
      });
      AgentUi.define({
        agent: NoPlaces,
        // @ts-expect-error: у описания без мест место объявить нельзя
        places: { tasks: tasksPlace() },
      });
    };

    expect(wrong).toBeFunction();
  });

  test('тексты не той формы — ошибка типа', () => {
    const wrong = () => {
      const spec = { agent: NoPlaces, places: {} } as const;
      AgentUi.define({
        ...spec,
        // @ts-expect-error: срок подставляет функция, а не строка
        texts: { monthLimit: 'В январе.' },
      });
      AgentUi.define({
        ...spec,
        // @ts-expect-error: срок подставляет функция, а не строка
        texts: { pausedAgain: 'Позже.' },
      });
      AgentUi.define({
        ...spec,
        // @ts-expect-error: такого текста нет
        texts: { weekLimit: 'На неделю хватит.' },
      });
    };

    expect(wrong).toBeFunction();
  });

  test('верное объявление проходит граф', () => {
    expect(uiLines(reportOf(AgentExampleUi))).toEqual([]);
  });

  test('адрес места — не старт его сторис: UI-03', () => {
    const ui = AgentUi.define({
      agent: TwoPlacesManifest,
      places: {
        ...twoPlaces(),
        people: {
          label: 'Карточка',
          story: () => PlanTasksStoryDef,
          address: () => UserCardScreenDef.at({ userId: OWNER }),
        },
      },
    });

    expect(reportOf(ui).rule('UI-03').join('\n')).toContain('toPeople');
  });

  test('модуля агента нет в приложении: UI-22 на чтение, вопрос и конец', () => {
    const bare = AppDef.define({
      name: AgentExampleAppDef.name,
      label: AgentExampleAppDef.label,
      description: AgentExampleAppDef.description,
      modules: AgentExampleAppDef.modules.filter((m) => m.name !== 'agent'),
      processes: AgentExampleAppDef.processes,
    });

    const lines = reportOf(AgentExampleUi, bare).rule('UI-22').join('\n');

    expect(lines).toContain('getAnswer');
    expect(lines).toContain('ask');
    expect(lines).toContain('endTalk');
    expect(reportOf(AgentExampleUi, bare).rule('UI-22')).toHaveLength(3);
  });
});
