import { describe, expect, test } from 'bun:test';
import { AppChatViews, PlainText, ScreenComposer } from 'dmg-ui/chat-ui';
import { MemoryMessenger } from 'dmg-ui/chat-ui/testing';
import {
  profileChatViews,
  todoChatViews,
  usersChatViews,
} from 'dmg-ui/example';
import { RuntimeKit } from 'dmg-ui/testing/fixtures';
import {
  AgentExampleUi,
  agentKit,
  agentSetOf,
  answered,
  GetAnswerUcDef,
  type Reply,
  TwoPlacesManifest,
  twoPlaces,
} from '../testing/agent-ui.fixture';
import { agentChatViews } from './agent.view';
import { AgentUi } from './agent-ui';

// Показ экрана разговора в беседе: текст по тому, что в данных, и кнопки без
// «Спросить» — вопрос пишут текстом.

type Params = Parameters<AgentUi['screen']['at']>[0];

const ALMATY = { locale: 'ru-RU', timeZone: 'Asia/Almaty' };
const MOSCOW = { locale: 'ru-RU', timeZone: 'Europe/Moscow' };
/** Полночь 1 января 2027 в `Asia/Almaty`. */
const NEW_YEAR = Date.UTC(2026, 11, 31, 19);
/** 19:05 в `Asia/Almaty`. */
const EVENING = Date.UTC(2026, 11, 24, 14, 5);

const DAY_LIMIT =
  'На сегодня вопросы агенту закончились, завтра можно снова. Остальное в боте работает как обычно.';
const MONTH_LIMIT =
  'В этом месяце вопросы агенту закончились, с 1 января можно снова. Остальное в боте работает как обычно.';
const FAILED =
  'Сейчас ответить не получилось. Попробуй ещё раз чуть позже: этот вопрос в дневной предел не вошёл. Остальное в боте работает как обычно.';
const PAUSED =
  'Ответить пока не получается. Попробуй через час, эти вопросы в дневной предел не вошли. Остальное в боте работает как обычно.';
const PAUSED_AGAIN =
  'Ответить пока не получается. Попробуй после 19:05, эти вопросы в дневной предел не вошли. Остальное в боте работает как обычно.';
const CHANGED =
  'Ответ не пришёл: прежний разговор закончился, пока агент думал. Спроси ещё раз.';

const show = async (
  params: Params,
  reply: Reply = answered(),
  ui: AgentUi = AgentExampleUi,
  place: { locale: string; timeZone: string } = ALMATY,
) => {
  const kit = agentKit(ui);
  kit.ucs.answer(GetAnswerUcDef, reply);
  const agent = await kit.runtime.open(
    ui.screen.at(params),
    RuntimeKit.options(place),
  );
  const views = AppChatViews.ofSet(agentSetOf(ui), [
    todoChatViews,
    usersChatViews,
    profileChatViews,
    agentChatViews(ui),
  ]);
  const composer = new ScreenComposer(
    views,
    MemoryMessenger.editing().capabilities,
  );
  const composed = composer.compose(agent.view(), true);
  const [message] = composed.messages;
  return {
    text: message === undefined ? '' : PlainText.of(message.text),
    labels: (message?.options ?? []).map((option) => option.label),
    count: composed.messages.length,
    history: composed.history,
  };
};

const OUTCOMES: readonly (readonly [string, Params, string])[] = [
  ['dayLimit', { outcome: 'dayLimit' }, DAY_LIMIT],
  ['monthLimit', { outcome: 'monthLimit', until: NEW_YEAR }, MONTH_LIMIT],
  ['failed', { outcome: 'failed' }, FAILED],
  ['paused', { outcome: 'paused', until: EVENING }, PAUSED],
  [
    'paused again',
    { outcome: 'paused', until: EVENING, again: true },
    PAUSED_AGAIN,
  ],
  ['changed', { outcome: 'changed' }, CHANGED],
];

describe('представление разговора', () => {
  test('приглашение — текст образца, только «Выйти»', async () => {
    expect(await show({ fresh: true })).toMatchObject({
      text: 'Спроси своими словами — следующее сообщение прочитает агент. Например: „сколько у меня шагов за ноябрь“. Я вижу то же, что и ты в боте, и пока только отвечаю. Вопрос и данные для ответа, вместе с именами, уходят ИИ-сервису. Другие люди в боте твоих вопросов не видят.',
      labels: ['Выйти'],
      count: 1,
    });
  });

  test('ответ с местом — текст ответа, место и «Выйти»', async () => {
    expect(await show({}, answered('Три задачи', 'tasks'))).toMatchObject({
      text: 'Три задачи',
      labels: ['Мои задачи', 'Выйти'],
    });
  });

  test.each(OUTCOMES)('%s — свой текст и «Выйти»', async (_, params, text) => {
    expect(await show(params)).toMatchObject({
      text,
      labels: ['Выйти'],
      count: 1,
    });
  });

  test('у человека не полночь — в тексте его время и дата', async () => {
    const params = { outcome: 'monthLimit', until: NEW_YEAR } as const;

    expect((await show(params, answered(), AgentExampleUi, MOSCOW)).text).toBe(
      'В этом месяце вопросы агенту закончились, 31 декабря после 22:00 по твоему времени можно снова. Остальное в боте работает как обычно.',
    );
  });

  test('локаль человека слов не меняет', async () => {
    const english = { ...ALMATY, locale: 'en' };
    const month = { outcome: 'monthLimit', until: NEW_YEAR } as const;

    expect((await show(month, answered(), AgentExampleUi, english)).text).toBe(
      MONTH_LIMIT,
    );
  });

  test('ключ следа в истории постоянный и не несёт ответа', async () => {
    const one = await show({}, answered('Три задачи'));
    const two = await show({ fresh: true });

    expect([one.history, two.history]).toEqual(['agent', 'agent']);
  });

  test('свои тексты продукта заменяют названные, остальные прежние', async () => {
    const ui = AgentUi.define({
      agent: TwoPlacesManifest,
      places: twoPlaces(),
      texts: {
        invitation: 'Спроси про шаги.',
        monthLimit: () => 'Вернёмся в январе.',
        pausedAgain: (after) => `Жди ${after}.`,
      },
    });
    const textOf = async (params: Params) =>
      (await show(params, answered(), ui)).text;

    expect(await textOf({ fresh: true })).toBe('Спроси про шаги.');
    expect(await textOf({ outcome: 'monthLimit', until: NEW_YEAR })).toBe(
      'Вернёмся в январе.',
    );
    expect(
      await textOf({ outcome: 'paused', until: EVENING, again: true }),
    ).toBe('Жди 19:05.');
    expect(await textOf({ outcome: 'paused', until: EVENING })).toBe(PAUSED);
    expect(await textOf({ outcome: 'dayLimit' })).toBe(DAY_LIMIT);
    expect(await textOf({ outcome: 'failed' })).toBe(FAILED);
    expect(await textOf({ outcome: 'changed' })).toBe(CHANGED);
  });
});
