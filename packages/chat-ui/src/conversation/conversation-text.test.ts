import { describe, expect, test } from 'bun:test';
import { type DomainError, err, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  Availability,
  CodeLoader,
  CodeLoaders,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationTextOverrides } from './conversation.types';

// Текст, которого экран не ждёт (D-UI-228): короткий ответ отдельным
// сообщением, экран выше не тронут, его кнопки работают, ничего не исполнено.

/** Основного действия нет; «Стереть» — с подтверждением. */
const HallScreenDef = ScreenDef.define({
  name: 'hall',
  label: 'Прихожая',
  description: 'Экран без основного действия.',
  reads: [],
  data: v.object({}),
  actions: {
    ping: { label: 'Пинг', description: 'Действие без входа.' },
    wipe: {
      label: 'Стереть',
      description: 'С подтверждением.',
      confirm: { label: 'Стереть всё?', description: 'Вернуть нельзя.' },
    },
  },
});

/** Основное действие без полей. */
const BellScreenDef = ScreenDef.define({
  name: 'bell',
  label: 'Звонок',
  description: 'Основное действие без полей.',
  reads: [],
  data: v.object({}),
  actions: { ring: { label: 'Позвонить', description: 'Без входа.' } },
  primary: 'ring',
});

/** Основное действие с полем, скрытое доступностью; рядом видимое. */
const GateScreenDef = ScreenDef.define({
  name: 'gate',
  label: 'Ворота',
  description: 'Основное действие скрыто.',
  reads: [],
  data: v.object({}),
  actions: {
    fill: {
      label: 'Заполнить',
      description: 'Скрытое основное с полем.',
      input: v.object({ title: v.pipe(v.string(), v.title('Название')) }),
    },
    knock: { label: 'Постучать', description: 'Без входа.' },
  },
  primary: 'fill',
});

/** Экран вовсе без кнопок. */
const VoidScreenDef = ScreenDef.define({
  name: 'void',
  label: 'Пустота',
  description: 'Экран без действий.',
  reads: [],
  data: v.object({}),
});

class HallCode extends ScreenCode<typeof HallScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof HallScreenDef>> = {
    ping: { done: () => HallScreenDef.at({}) },
    wipe: { done: () => HallScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class BellCode extends ScreenCode<typeof BellScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof BellScreenDef>> = {
    ring: { done: () => BellScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class GateCode extends ScreenCode<typeof GateScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof GateScreenDef>> = {
    fill: { done: () => GateScreenDef.at({}) },
    knock: { done: () => GateScreenDef.at({}) },
  };

  override readonly availability = { fill: () => Availability.hidden() };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class VoidCode extends ScreenCode<typeof VoidScreenDef> {
  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

/** Экран, чья загрузка падает: вид в отказе. */
const DownScreenDef = ScreenDef.define({
  name: 'down',
  label: 'Сбой',
  description: 'Загрузка не удаётся.',
  reads: [],
  data: v.object({}),
});

class DownCode extends ScreenCode<typeof DownScreenDef> {
  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    throw new Error('нет связи');
  }
}

const RoomsUiModuleDef = UiModuleDef.define({
  name: 'rooms',
  label: 'Комнаты',
  description: 'Экраны, не ждущие текста.',
  screens: [
    HallScreenDef,
    BellScreenDef,
    GateScreenDef,
    VoidScreenDef,
    DownScreenDef,
  ],
  stories: [],
});

const RoomsSetDef = UiSetDef.define({
  name: 'roomUi',
  label: 'Набор комнат',
  description: 'Экраны, не ждущие текста.',
  app: ExampleAppDef,
  modules: [RoomsUiModuleDef],
});

const RoomsAppDef = UiAppDef.define({
  name: 'roomDialog',
  label: 'Комнаты в диалоге',
  description: 'Приложение UI экранов, не ждущих текста.',
  set: RoomsSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Прихожая',
      description: 'Прихожая.',
      address: HallScreenDef.at({}),
    },
    bell: {
      label: 'Звонок',
      description: 'Звонок.',
      address: BellScreenDef.at({}),
    },
    gate: {
      label: 'Ворота',
      description: 'Ворота.',
      address: GateScreenDef.at({}),
    },
    void: {
      label: 'Пустота',
      description: 'Пустота.',
      address: VoidScreenDef.at({}),
    },
    down: {
      label: 'Сбой',
      description: 'Сбой.',
      address: DownScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(RoomsSetDef, [
  ChatViews.of(RoomsUiModuleDef, [
    ScreenPresenter.for(HallScreenDef, () => 'Прихожая'),
    ScreenPresenter.for(BellScreenDef, () => 'Звонок'),
    ScreenPresenter.for(GateScreenDef, () => 'Ворота'),
    ScreenPresenter.for(VoidScreenDef, () => 'Пустота'),
    ScreenPresenter.for(DownScreenDef, () => 'Сбой'),
  ]),
]);

const PEER = 'peer-a';

const sceneOf = (texts?: ConversationTextOverrides) => {
  const messenger = MemoryMessenger.editing();
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(RoomsSetDef, [
      CodeLoaders.of(RoomsUiModuleDef, [
        CodeLoader.screen(HallScreenDef, async () => new HallCode()),
        CodeLoader.screen(BellScreenDef, async () => new BellCode()),
        CodeLoader.screen(GateScreenDef, async () => new GateCode()),
        CodeLoader.screen(VoidScreenDef, async () => new VoidCode()),
        CodeLoader.screen(DownScreenDef, async () => new DownCode()),
      ]),
    ]),
  );
  let requests = 0;
  let epochs = 0;
  let ids = 0;
  const conversation = new Conversation({
    app: RoomsAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger,
    logger: new MemoryLogger(),
    peer: PEER,
    person: testUuid(1),
    home: 'start',
    ...(texts === undefined ? {} : { texts }),
    epochs: () => {
      epochs += 1;
      return `ep${String(epochs).padStart(3, '0')}`;
    },
  });
  const head = () => {
    ids += 1;
    return { id: `s-${ids}`, peer: PEER, sender: 'sender-a' };
  };
  const lines = () =>
    messenger.chat(PEER).map(({ message, retired }) => ({
      text: PlainText.of(message.text),
      // Ушедшее сообщение кнопок не показывает.
      labels: retired ? [] : message.options.map((option) => option.label),
      options: message.options,
    }));
  const last = () => {
    const line = lines().at(-1);
    if (line === undefined) throw new Error('сообщений нет');
    return line;
  };
  return {
    lines,
    last,
    enter: (name: string) =>
      conversation.receive({ ...head(), kind: 'enter', entry: name }),
    say: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    failNext: () => messenger.failNext('unavailable'),
    /** Пока идёт `work`, ни правка, ни новое сообщение не доходят. */
    unsent: async (work: () => Promise<unknown>) => {
      const { show, update } = messenger;
      messenger.show = async () => err({ reason: 'unavailable' });
      messenger.update = async () => err({ reason: 'unavailable' });
      await work();
      messenger.show = show;
      messenger.update = update;
    },
    /** Нажатие кнопки последнего сообщения, где она есть и не снята. */
    press: (label: string) => {
      const line = lines().findLast((l) => l.labels.includes(label));
      const ref = line?.options.find((o) => o.label === label)?.ref;
      if (ref === undefined) throw new Error(`нет варианта «${label}»`);
      const at = head();
      return conversation.receive({
        ...at,
        kind: 'press',
        ref,
        press: `p-${at.id}`,
      });
    },
    acted: () => kit.observer.records.filter((r) => r.kind === 'acted').length,
  };
};

describe('Conversation — текст, которого экран не ждёт', () => {
  test.each([
    ['start', 'Пинг', 'основного действия нет'],
    ['gate', 'Постучать', 'основное скрыто'],
    ['bell', 'Позвонить', 'основное без полей'],
  ])(
    '%s, %s — %s: ответ отдельным сообщением, экран не тронут, кнопка работает',
    async (name, label) => {
      const s = sceneOf();
      await s.enter(name);
      const screen = s.lines();

      await s.say('Привет');

      expect(s.lines().slice(0, -1)).toEqual(screen);
      expect(s.last()).toEqual({
        text: CONVERSATION_TEXTS.noText,
        labels: [],
        options: [],
      });
      expect(s.acted()).toBe(0);

      await s.press(label);

      expect(s.acted()).toBe(1);
    },
  );

  test('два текста подряд — два ответа, экран один и работает', async () => {
    const s = sceneOf();
    await s.enter('start');
    const screen = s.lines();

    await s.say('Раз');
    await s.say('Два');

    expect(s.lines().slice(0, 1)).toEqual(screen);
    expect(
      s
        .lines()
        .slice(1)
        .map((line) => line.text),
    ).toEqual([CONVERSATION_TEXTS.noText, CONVERSATION_TEXTS.noText]);

    await s.press('Пинг');

    expect(s.acted()).toBe(1);
  });

  test('текст на вопросе подтверждения — вопрос цел, «Да» следом исполняет', async () => {
    const s = sceneOf();
    await s.enter('start');
    await s.press('Стереть');
    const asked = s.last();
    const before = s.acted();

    await s.say('да');

    expect(s.lines().at(-2)).toEqual(asked);
    expect(s.last().text).toBe(CONVERSATION_TEXTS.noText);
    expect(s.acted()).toBe(before);

    await s.press('Да');

    expect(s.acted()).toBe(before + 1);
  });

  test('вид в отказе загрузки — ответ заметкой, «Повторить» остаётся выше', async () => {
    const s = sceneOf();
    await s.enter('down');

    await s.say('Привет');

    expect(s.lines()).toHaveLength(2);
    expect(s.lines()[0]?.labels).toContain(VIEW_TEXTS.retry);
    expect(s.last().text).toBe(CONVERSATION_TEXTS.noText);
  });

  test('у экрана вовсе нет кнопок — ответ не зовёт нажать кнопку', async () => {
    const s = sceneOf();
    await s.enter('void');

    await s.say('Привет');

    expect(s.last().labels).toEqual([]);
    expect(s.last().text).toBe(CONVERSATION_TEXTS.noTextBare);
  });

  test('экран не дошёл — текст приносит его с ответом первым абзацем, следующий текст — заметка', async () => {
    const s = sceneOf();
    s.failNext();
    await s.enter('start');
    expect(s.lines()).toEqual([]);

    await s.say('Привет');

    expect(s.lines()).toHaveLength(1);
    expect(s.last().text).toBe(`${CONVERSATION_TEXTS.noTextBare}\n\nПрихожая`);
    expect(s.last().labels).toContain('Пинг');

    await s.say('Привет');

    expect(s.last().text).toBe(CONVERSATION_TEXTS.noText);
  });

  test('экран не дошёл поверх другого — в чате прежний: текст приносит новый с ответом', async () => {
    const s = sceneOf();
    await s.enter('start');
    await s.unsent(() => s.enter('bell'));
    expect(s.lines()).toHaveLength(1);

    await s.say('Привет');

    expect(s.last().text).toStartWith(`${CONVERSATION_TEXTS.noTextBare}\n\n`);
    expect(s.last().labels).toContain('Позвонить');
  });

  test('без своих слов продукта — тексты пакета дословно', () => {
    expect(CONVERSATION_TEXTS.noText).toBe(
      'Сейчас я не жду текста, поэтому сообщение не принято — его никто не прочтёт. Выбери кнопку выше.',
    );
    expect(CONVERSATION_TEXTS.noTextBare).toBe(
      'Сейчас я не жду текста, поэтому сообщение не принято — его никто не прочтёт.',
    );
  });

  test('слова продукта (`texts.noText`): под экраном с кнопками — `above`, без кнопок и над видом — `bare`', async () => {
    const s = sceneOf({
      noText: { above: 'Кнопки выше-a1', bare: 'Не читаем-a1' },
    });
    await s.enter('start');
    await s.say('Привет');
    expect(s.last().text).toBe('Кнопки выше-a1');

    await s.enter('void');
    await s.say('Привет');
    expect(s.last().text).toBe('Не читаем-a1');

    await s.unsent(() => s.enter('bell'));
    await s.say('Привет');
    expect(s.last().text).toBe('Не читаем-a1\n\nЗвонок');
  });

  test('заменена только устаревшая кнопка — ответ на текст пакета', async () => {
    const s = sceneOf({ closed: 'Закрыт-a2' });
    await s.enter('start');

    await s.say('Привет');

    expect(s.last().text).toBe(CONVERSATION_TEXTS.noText);
  });
});
