import { describe, expect, test } from 'bun:test';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import { Conversations, MemoryConversationStore } from 'dmg-ui/chat-ui';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import { TelegramMessenger, TelegramUpdates } from 'dmg-ui/tg-bot';
import {
  type BotChatLine,
  MemoryBotApi,
  type TestTextEntity,
  TestUpdates,
} from '.';
import {
  MarkedAppDef,
  MarkedSetDef,
  markedAppLoaders,
  markedAppViews,
  markedWorld,
} from './telegram-marked.fixture';

// Текст с оформлением в Telegram насквозь (D-UI-231): оформление клиента —
// строка с markdown у действия, показ её теми же сущностями, правка блоком
// кода туда и обратно.

const A = testUuid(1);
const CHAT = 7350001234;
const tmp = useTempDir('dmg-ui-telegram-marked-');
const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

const scene = (about = '') => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  const context = { bus, logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const server = new UiServer({
    set: MarkedSetDef,
    dispatch: new ApiAppDispatch(example.api),
    context,
  });
  const api = new MemoryBotApi();
  const updates = new TestUpdates();
  const messenger = new TelegramMessenger({ api, logger });
  const world = markedWorld(about);
  let epoch = 0;
  const conversations = new Conversations({
    app: MarkedAppDef,
    codes: markedAppLoaders(world),
    server,
    views: markedAppViews(),
    observer: new MemoryUiObserver(),
    messenger,
    store: new MemoryConversationStore(),
    logger,
    people: async () => A,
    peers: async () => String(CHAT),
    callers: example.callers,
    places,
    epochs: () => {
      epoch += 1;
      return `e${String(epoch).padStart(4, '0')}`;
    },
  });
  const telegram = new TelegramUpdates({
    conversations,
    messenger,
    logger,
    entryPoints: [{ entry: 'start', via: 'command', key: 'start' }],
    bot: 7350009000,
  });
  const chat = (): readonly BotChatLine[] => api.chat(CHAT);
  return {
    world,
    logger,
    chat,
    say: (text: string, entities?: readonly TestTextEntity[]) =>
      telegram.receive(updates.text(CHAT, text, entities)),
    press: async (label: string) => {
      const line = chat().findLast((l) =>
        l.keyboard.flat().some((button) => button.text === label),
      );
      const button = line?.keyboard.flat().find((one) => one.text === label);
      if (
        line === undefined ||
        button === undefined ||
        !('callback_data' in button)
      ) {
        throw new Error(`нет кнопки «${label}»`);
      }
      await telegram.receive(
        updates.press(CHAT, button.callback_data, line.message_id),
      );
    },
  };
};

/** Сущности сообщения бота без смещений: тип и его текст. */
const styled = (line: BotChatLine | undefined) =>
  (line?.entities ?? []).map((entity) => [
    entity.type,
    line?.text.slice(entity.offset, entity.offset + entity.length),
  ]);

const PRIOR = '**Сайты** для *малого бизнеса*';

describe('Telegram — текст с оформлением', () => {
  test('оформленное клиентом — строка с markdown, показ — теми же стилями', async () => {
    const s = scene();
    await s.say('/start');
    await s.press('Описание');
    const text = 'Сайты для *малого бизнеса*';

    await s.say(text, [{ type: 'bold', offset: 0, length: 5 }]);

    expect(s.world.about).toBe(PRIOR);
    expect(styled(s.chat().at(-1))).toEqual([
      ['bold', 'Сайты'],
      ['italic', 'малого бизнеса'],
    ]);
    expect(JSON.stringify(s.logger.records)).not.toContain('Сайты');
  });

  test('правка: два сообщения, присланный обратно блок — прежняя строка', async () => {
    const s = scene(PRIOR);
    await s.say('/start');
    const before = s.chat().length;

    await s.press('Описание');

    const [block, question] = s.chat().slice(before);
    expect(s.chat()).toHaveLength(before + 2);
    expect(block?.text).toBe(PRIOR);
    expect(styled(block)).toEqual([['pre', PRIOR]]);
    expect(block?.keyboard).toEqual([]);
    expect(question?.text).toContain('Прежний текст — выше.');

    // Скопированный блок клиент присылает блоком; человек поправил слово.
    const edited = PRIOR.replace('Сайты', 'Боты');
    await s.say(edited, [{ type: 'pre', offset: 0, length: edited.length }]);

    expect(s.world.about).toBe(edited);
  });

  test('тройные кавычки знаками без сущностей — их содержимое', async () => {
    const s = scene();
    await s.say('/start');
    await s.press('Описание');

    await s.say(`\`\`\`\n${PRIOR}\n\`\`\``);

    expect(s.world.about).toBe(PRIOR);
  });

  test('тот же текст без блока — оформление то же', async () => {
    const s = scene(PRIOR);
    await s.say('/start');
    await s.press('Описание');

    await s.say(PRIOR);

    expect(s.world.about).toBe(PRIOR);
  });
});
