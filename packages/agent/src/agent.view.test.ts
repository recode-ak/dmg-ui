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
import { AGENT_TEXTS } from './agent-ui.const';

// Показ экрана разговора в беседе: текст по тому, что в данных, и кнопки без
// «Спросить» — вопрос пишут текстом.

type Params = Parameters<AgentUi['screen']['at']>[0];

const show = async (
  params: Params,
  reply: Reply = answered(),
  ui: AgentUi = AgentExampleUi,
) => {
  const kit = agentKit(ui);
  kit.ucs.answer(GetAnswerUcDef, reply);
  const agent = await kit.runtime.open(
    ui.screen.at(params),
    RuntimeKit.options(),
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

const OUTCOMES = [
  ['dayLimit', AGENT_TEXTS.failed],
  ['monthLimit', AGENT_TEXTS.failed],
  ['failed', AGENT_TEXTS.failed],
  ['paused', AGENT_TEXTS.failed],
  ['changed', AGENT_TEXTS.changed],
] as const;

describe('представление разговора', () => {
  test('приглашение — текст образца, только «Выйти»', async () => {
    expect(await show({ fresh: true })).toMatchObject({
      text: 'Спроси своими словами — следующее сообщение прочитает агент. Например: „сколько шагов я прошёл за ноябрь“. Я вижу то же, что и ты в боте, и пока только отвечаю. Вопрос и данные для ответа уходят ИИ-сервису.',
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

  test('неудача — утверждённый текст', async () => {
    expect((await show({ outcome: 'failed' })).text).toBe(
      'Сейчас ответить не получилось. Попробуй ещё раз чуть позже: этот вопрос в счёт не пошёл. Остальное в боте работает как обычно.',
    );
  });

  test.each(OUTCOMES)('%s — свой текст и «Выйти»', async (outcome, text) => {
    expect(await show({ outcome })).toMatchObject({
      text,
      labels: ['Выйти'],
    });
  });

  test('конфликт — «Разговор изменился»', () => {
    expect(AGENT_TEXTS.changed).toBe(
      'Разговор изменился, пока готовился ответ. Спроси ещё раз.',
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
      texts: { invitation: 'Спроси про шаги.' },
    });

    expect((await show({ fresh: true }, answered(), ui)).text).toBe(
      'Спроси про шаги.',
    );
    expect((await show({ outcome: 'failed' }, answered(), ui)).text).toBe(
      AGENT_TEXTS.failed,
    );
    expect((await show({ outcome: 'changed' }, answered(), ui)).text).toBe(
      AGENT_TEXTS.changed,
    );
  });
});
