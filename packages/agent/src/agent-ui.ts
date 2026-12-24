import { CoreErrors, F } from 'dmg-core';
import {
  type AnyAgentManifest,
  AskUcDef,
  EndTalkUcDef,
  GetAnswerUcDef,
} from 'dmg-core/agent';
import {
  CodeLoader,
  CodeLoaders,
  ScreenDef,
  StoryDef,
  UiModuleDef,
} from 'dmg-ui';
import * as v from 'valibot';
import { AGENT_TEXTS } from './agent-ui.const';
import type {
  AgentActionSpecs,
  AgentPlaceSpec,
  AgentTexts,
  AgentUiSpec,
} from './agent-ui.types';

const PACKAGE = 'dmg-ui';

const until = F.timestamp('до которого агент не отвечает');

/** Отличает вопрос во время перерыва от неудачи, которая его начала. */
const again = v.optional(
  v.pipe(v.literal(true), v.description('Перерыв уже шёл')),
);

const say = <const T extends string>(value: T, description: string) =>
  v.pipe(v.literal(value), v.description(description));

const answer = GetAnswerUcDef.output.entries.answer.wrapped;

const outcome = v.picklist([
  'dayLimit',
  'monthLimit',
  'failed',
  'paused',
  'changed',
]);

const params = v.strictObject({
  fresh: v.optional(
    v.pipe(v.boolean(), v.description('Начать разговор заново')),
  ),
  outcome: v.optional(
    v.pipe(outcome, v.description('Чем кончился вопрос без ответа')),
  ),
  until: v.optional(until),
  again,
});

const data = v.variant('say', [
  v.object({ say: say('invitation', 'Приглашение спросить') }),
  v.object({ say: say('answer', 'Ответ агента'), answer }),
  v.object({ say: say('dayLimit', 'Вопросы на сегодня кончились') }),
  v.object({
    say: say('monthLimit', 'Вопросы на этот месяц кончились'),
    until,
  }),
  v.object({ say: say('failed', 'Ответить не получилось') }),
  v.object({ say: say('paused', 'Агент приостановлен'), until, again }),
  v.object({ say: say('changed', 'Разговор изменился') }),
]);

const example = <const P, const D>(
  label: string,
  data: D,
  params: P = {} as P,
) => ({ label, description: `${label}.`, params, data });

// Сроки примеров: полночь 1 декабря и 13:00 20 ноября 2026 в `Asia/Oral`.
const MONTH_UNTIL = Date.UTC(2026, 10, 30, 19);
const PAUSE_UNTIL = Date.UTC(2026, 10, 20, 8);

/** Пример ответа называет первое место: кнопка места видна в альбоме. */
const examplesOf = (place: string | undefined) => ({
  invitation: example('Приглашение', { say: 'invitation' }),
  answer: example('Ответ', {
    say: 'answer',
    answer: {
      text: 'За ноябрь — двенадцать задач.',
      ...(place === undefined ? {} : { place }),
    },
  }),
  dayLimit: example('Дневной предел', { say: 'dayLimit' }),
  monthLimit: example('Месячный предел', {
    say: 'monthLimit',
    until: MONTH_UNTIL,
  }),
  failed: example('Неудача', { say: 'failed' }),
  paused: example('Перерыв', { say: 'paused', until: PAUSE_UNTIL }),
  pausedAgain: example('Вопрос во время перерыва', {
    say: 'paused',
    until: PAUSE_UNTIL,
    again: true,
  }),
  changed: example('Разговор изменился', { say: 'changed' }),
});

/** Имя действия перехода к месту `key`. */
export const placeAction = (key: string) =>
  `to${key.charAt(0).toUpperCase()}${key.slice(1)}` as const;

const agentScreen = (
  places: readonly (readonly [string, AgentPlaceSpec])[],
) => {
  const actions: AgentActionSpecs = {
    ask: {
      label: 'Спросить',
      description: 'Задаёт агенту вопрос.',
      hint: 'напиши вопрос сообщением',
      uc: AskUcDef,
      fields: [{ name: 'text', meaning: { label: 'Вопрос' } }],
    },
    ...Object.fromEntries(
      places.map(([key, place]) => [
        placeAction(key),
        {
          label: place.label,
          description: `Переход по ответу агента: ${place.label}.`,
          to: () => [place.address().screen],
        },
      ]),
    ),
    finish: {
      label: 'Выйти',
      description: 'Заканчивает разговор.',
      uc: EndTalkUcDef,
      back: true,
    },
  };
  return ScreenDef.define({
    name: 'agent',
    label: 'Агент',
    description: 'Разговор с агентом: вопрос своими словами и ответ.',
    params,
    reads: [GetAnswerUcDef],
    data,
    talk: { end: 'finish' },
    primary: 'ask',
    actions,
    exits: {
      finished: { label: 'Разговор окончен', note: false },
    },
    catches: [CoreErrors.VERSION_CONFLICT],
    examples: examplesOf(places[0]?.[0]),
  });
};

/** Def экрана разговора. */
export type AgentScreenDef = ReturnType<typeof agentScreen>;

const askAgentStory = (
  screen: AgentScreenDef,
  places: readonly (readonly [string, AgentPlaceSpec])[],
) =>
  StoryDef.define({
    name: 'askAgent',
    label: 'Спросить агента',
    description: 'Пользователь спрашивает приложение своими словами.',
    callers: ['user'],
    goal: 'чтобы узнать о своём деле своими словами',
    start: screen,
    screens: [screen],
    leads: () => [...new Set(places.map(([, place]) => place.story()))],
    outcomes: {
      finished: {
        label: 'Разговор окончен',
        description: 'Пользователь вышел из разговора.',
        exits: [screen.exits.finished],
        after: 'home',
      },
    },
  });

/**
 * Разговор с агентом в приложении: экран, сторис, UI-модуль и вход. Файлов
 * модуля в проекте нет (`suppliedBy`); код — `agentCodes`, представление —
 * `agentChatViews`.
 * @see ./agent-ui.test.ts
 */
export class AgentUi {
  readonly screen: AgentScreenDef;
  readonly story;
  readonly module;
  readonly entry;
  readonly places: Readonly<Record<string, AgentPlaceSpec>>;
  readonly texts: AgentTexts;

  private constructor(
    places: Readonly<Record<string, AgentPlaceSpec>>,
    texts: AgentTexts,
  ) {
    const list = Object.entries(places);
    this.places = places;
    this.texts = texts;
    this.screen = agentScreen(list);
    this.story = askAgentStory(this.screen, list);
    this.module = UiModuleDef.define({
      name: 'agent',
      label: 'Агент',
      description: 'Разговор с агентом приложения.',
      suppliedBy: PACKAGE,
      screens: [this.screen],
      stories: [this.story],
    });
    this.entry = {
      label: 'Спросить агента',
      description: 'Новый разговор с агентом.',
      address: this.screen.at({ fresh: true }),
      text: true,
    } as const;
  }

  static define<const M extends AnyAgentManifest>(
    spec: AgentUiSpec<M>,
  ): AgentUi {
    AgentUi.verifyPlaces(spec.agent.places, spec.places);
    return new AgentUi(spec.places, AgentUi.textsOf(spec.texts));
  }

  // Тип держит только литерал: через переменную лишнее место проходит.
  private static verifyPlaces(declared: object, given: object): void {
    const extra = Object.keys(given).filter(
      (key) => !Object.hasOwn(declared, key),
    );
    const missing = Object.keys(declared).filter(
      (key) => !Object.hasOwn(given, key),
    );
    const parts = [
      ['лишние', extra],
      ['недостающие', missing],
    ] as const;
    const found = parts
      .filter(([, keys]) => keys.length > 0)
      .map(([what, keys]) => `${what}: ${keys.join(', ')}`);
    if (found.length > 0) {
      throw new Error(
        `AgentUi: места не по описанию агента — ${found.join('; ')}`,
      );
    }
  }

  /**
   * Текст функцией на образце срока: пустой или бросок у человека оставил бы
   * сообщение без слов или молчащий бот.
   */
  private static tried(name: string, text: (words: string) => unknown) {
    try {
      return text(name === 'monthLimit' ? 'с 1 января' : '19:05');
    } catch (cause) {
      throw new Error(`AgentUi: текст ${name} бросает`, { cause });
    }
  }

  /** Умолчания поверх них — тексты продукта; `undefined` умолчания не стирает. */
  private static textsOf(own: Partial<AgentTexts> = {}): AgentTexts {
    const given = Object.entries(own).filter(([, text]) => text !== undefined);
    for (const [name, text] of given) {
      const shown: unknown =
        typeof text === 'function' ? AgentUi.tried(name, text) : text;
      if (typeof shown !== 'string' || shown.trim() === '') {
        throw new Error(`AgentUi: пустой текст ${name}`);
      }
    }
    return { ...AGENT_TEXTS, ...Object.fromEntries(given) };
  }
}

/** Реестр кода UI-модуля агента; код экрана грузится при первом открытии. */
export const agentCodes = (ui: AgentUi): CodeLoaders =>
  CodeLoaders.of(ui.module, [
    CodeLoader.screen(ui.screen, async () => {
      const { AgentScreenCode } = await import('./agent.scode');
      return new AgentScreenCode(ui);
    }),
  ]);
