import { describe, expect, test } from 'bun:test';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ActionInput, fieldMarked, InputForm } from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  MarkedAppDef,
  type MarkedWorld,
  markedLoaders,
  markedViews,
  markedWorld,
  SHORT_MAX,
} from '../../testing/marked-screen.fixture';
import { DialogTraces } from '../dialog/dialog-traces';
import type { Message } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { MessageFit } from '../messenger/message-fit';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { MAX_SIGNAL_TEXT } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';
import { WizardPreview } from './wizard-preview';

// Поле с оформлением в беседе (D-UI-231): строка с markdown из сигнала,
// прежний текст блоком перед вопросом и справка «Как оформить».

const A = testUuid(1);
const PEER = 'peer-a';

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const sceneOf = (
  options: {
    readonly world?: MarkedWorld;
    readonly messenger?: MemoryMessenger;
    readonly snapshot?: ConversationSnapshot;
    readonly history?: 'address';
  } = {},
) => {
  const messenger = options.messenger ?? MemoryMessenger.editing();
  const world = options.world ?? markedWorld();
  const kit = new RuntimeKit(markedLoaders(world));
  let requests = 0;
  let epochs = 0;
  let ids = 0;
  const conversation = new Conversation(
    {
      app: MarkedAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: markedViews(options.history),
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `ep${String(epochs).padStart(3, '0')}`;
      },
    },
    options.snapshot,
  );
  const head = () => {
    ids += 1;
    return {
      id: `s-${ids}-${options.snapshot === undefined ? 'a' : 'b'}`,
      peer: PEER,
      sender: 'sender-a',
    };
  };
  const shown = (): Shown[] =>
    messenger.journal.filter(
      (entry): entry is Shown => entry.op === 'sent' || entry.op === 'edited',
    );
  const latest = (): Shown => {
    const entry = shown()
      .reverse()
      .find((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('сообщений с кнопками нет');
    return entry;
  };
  const pressRef = (ref: string) =>
    conversation.receive({ ...head(), kind: 'press', ref, press: `p-${ids}` });
  const refOf = (label: string): string => {
    const option = latest().message.options.find((o) => o.label === label);
    if (option === undefined) throw new Error(`нет кнопки «${label}»`);
    return option.ref;
  };
  return {
    world,
    messenger,
    conversation,
    enter: () =>
      conversation.receive({ ...head(), kind: 'enter', entry: 'start' }),
    text: (text: string, marked?: string, replyTo?: string) =>
      conversation.receive({
        ...head(),
        kind: 'text',
        text,
        ...(marked === undefined ? {} : { marked }),
        ...(replyTo === undefined ? {} : { replyTo }),
      }),
    press: (label: string) => pressRef(refOf(label)),
    /** Сообщения, показанные после записи журнала `from`. */
    since: (from: number): Message[] =>
      messenger.journal
        .slice(from)
        .flatMap((entry) =>
          entry.op === 'sent' || entry.op === 'edited' ? [entry.message] : [],
        ),
    mark: () => messenger.journal.length,
    shown,
    latest,
    body: () => PlainText.of(latest().message.text),
    labels: () => latest().message.options.map((o) => o.label),
    draft: () => conversation.snapshot().draft,
  };
};

const block = (source: string) => new TextBuilder().codeBlock(source).build();
const PRIOR = '**Сайты** и [боты](https://a.kz)';
const { format, markedAbove, markedLong, prev, next } = WIZARD_TEXTS;

/** Экран открыт и нажата кнопка `label`; `from` — журнал до нажатия. */
const opened = async (
  label: string,
  world?: MarkedWorld,
  messenger?: MemoryMessenger,
) => {
  const s = sceneOf({
    ...(world === undefined ? {} : { world }),
    ...(messenger === undefined ? {} : { messenger }),
  });
  await s.enter();
  const from = s.mark();
  await s.press(label);
  return { s, from };
};

describe('Conversation — ввод с оформлением', () => {
  test('действие получает строку с markdown, показ — та же строка', async () => {
    const { s } = await opened('Описание');
    const from = s.mark();

    await s.text('Сайты и боты', PRIOR);

    expect(s.world.calls).toEqual([
      { action: 'about', input: { about: PRIOR } },
    ]);
    // За текстом вида идут строки номерами — сверяется его начало.
    const shown = new TextBuilder().marked(PRIOR).build();
    expect(s.since(from).at(-1)?.text.slice(0, shown.length)).toEqual([
      ...shown,
    ]);
  });

  test('первый текст основного действия без мастера — тоже marked', async () => {
    const s = sceneOf();
    await s.enter();

    await s.text('а б', 'а **б**');

    expect(s.world.calls).toEqual([
      { action: 'about', input: { about: 'а **б**' } },
    ]);
  });

  test('поле без метки получает прежний text', async () => {
    const { s } = await opened('Страница');

    await s.text('Имя', '**Имя**');
    await s.text('а', '*а*');
    await s.press(WIZARD_TEXTS.send);

    expect(s.world.calls).toEqual([
      { action: 'page', input: { title: 'Имя', about: '*а*' } },
    ]);
  });

  test.each([
    ['```\n*а*\n```', '*а*'],
    ['```md\n**а**\n```', 'md\n**а**'],
    ['а ```\n*а*\n```', 'а ```\n*а*\n```'],
    ['```\nа\n```\n```\nб\n```', '```\nа\n```\n```\nб\n```'],
    ['*а*', '*а*'],
  ])('без marked %j → %j', async (sent, taken) => {
    const { s } = await opened('Описание');

    await s.text(sent);

    expect(s.world.calls).toEqual([
      { action: 'about', input: { about: taken } },
    ]);
  });

  test.each([
    ['```Мы делаем сайты\nи ботов```', 'Мы делаем сайты\nи ботов'],
    ['```Мы делаем сайты и ботов```', 'Мы делаем сайты и ботов'],
    ['```Kaspi```', 'Kaspi'],
    ['```Kaspi\nмагазин```', 'Kaspi\nмагазин'],
    ['```Kaspi\nмагазин\n```', 'Kaspi\nмагазин'],
    ['```js\nx\n```', 'js\nx'],
    ['```500\nтенге```', '500\nтенге'],
    ['```  \nx\n```', 'x'],
    ['```\nа\n\nб\n```', 'а\n\nб'],
  ])('кавычки знаками %j — содержимое %j', async (sent, about) => {
    const { s } = await opened('Описание');

    await s.text(sent);

    expect(s.world.calls).toEqual([{ action: 'about', input: { about } }]);
  });

  test.each([
    '```\nа\n```\nзатем\n```\nб\n```',
    '```а``` и ```б```',
    '```\n```',
    'а ```б```',
  ])('не одни кавычки на всё сообщение %j — как есть', async (sent) => {
    const { s } = await opened('Описание');

    await s.text(sent);

    expect(s.world.calls).toEqual([
      { action: 'about', input: { about: sent } },
    ]);
  });

  test('прежний текст с блоком кода внутри, обёрнутый ещё раз, цел', async () => {
    const source = 'Вступление\n\n```\nкод\n```\nКонец';
    const { s } = await opened('Описание', markedWorld(source));

    await s.text(`\`\`\`\n${source}\n\`\`\``);

    expect(s.world.about).toBe(source);
  });

  const TWO = '```\nа\n```\nзатем\n```\nб\n```';
  const ONE = '```\nx\n```';
  const INNER = 'Вступление\n```\nкод\n```';
  const wrap = (source: string) => `\`\`\`\n${source}\n\`\`\``;

  test.each([
    ['«блок, слова, блок» без обёртки — целиком', TWO, TWO, TWO],
    ['«блок, слова, блок» в обёртке — без внешних', TWO, wrap(TWO), TWO],
    ['блок убран, обёртка есть — без неё', INNER, wrap('Новый'), 'Новый'],
    ['прежний — один блок, прислан как был — целиком', ONE, ONE, ONE],
    ['прежний — один блок, в обёртке — без внешних', ONE, wrap(ONE), ONE],
    ['прежнего нет, обёртка — без неё', '', wrap('Новый'), 'Новый'],
    ['прежнего нет, два блока — целиком', '', TWO, TWO],
  ])('кавычки и прежнее значение: %s', async (_, prior, sent, about) => {
    const { s } = await opened('Описание', markedWorld(prior));

    await s.text(sent);

    expect(s.world.calls).toEqual([{ action: 'about', input: { about } }]);
  });

  test('marked есть — блок кода в нём остаётся', async () => {
    const { s } = await opened('Описание');

    await s.text('x', '```\nx\n```');

    expect(s.world.calls).toEqual([
      { action: 'about', input: { about: '```\nx\n```' } },
    ]);
  });

  test('marked длиннее предела сигнала не читается, сигнал принят', async () => {
    const { s } = await opened('Описание');

    await s.text('а', 'б'.repeat(MAX_SIGNAL_TEXT + 1));

    expect(s.world.calls).toEqual([{ action: 'about', input: { about: 'а' } }]);
  });

  test('marked ровно по пределу сигнала читается', async () => {
    const { s } = await opened('Кратко');

    // Читается — значит отказ по длине поля; сам text «а» прошёл бы.
    await s.text('а', 'б'.repeat(MAX_SIGNAL_TEXT));

    expect(s.world.calls).toEqual([]);
  });

  test('набранный номер строки берётся по text, а не по marked', async () => {
    const s = sceneOf();
    await s.enter();

    await s.text('1', '**1**');

    expect(s.world.calls).toEqual([{ action: 'open', input: { itemId: 'a' } }]);
  });
});

describe('Conversation — правка текста с оформлением', () => {
  test('прежний текст — блоком перед вопросом, «Сейчас» нет', async () => {
    const { s, from } = await opened('Описание', markedWorld(PRIOR));
    const [first, question] = s.since(from);

    expect(s.since(from)).toHaveLength(2);
    expect(first?.text).toEqual(block(PRIOR));
    expect(first?.options).toEqual([]);
    expect(PlainText.of(question?.text ?? [])).toContain(markedAbove);
    expect(PlainText.of(question?.text ?? [])).not.toContain(
      WIZARD_TEXTS.current,
    );
  });

  test('присланный обратно блок оставляет строку как была', async () => {
    const { s } = await opened('Описание', markedWorld(PRIOR));

    await s.text(PRIOR, PRIOR);

    expect(s.world.about).toBe(PRIOR);
  });

  test('прежний текст — сам блок кода: кавычки не теряются', async () => {
    const source = '```\nx\n```';
    const { s, from } = await opened('Описание', markedWorld(source));

    expect(s.since(from)[0]?.text).toEqual(block(source));
    await s.text(source, source);

    expect(s.world.about).toBe(source);
  });

  test('пустое значение — ни блока, ни просьбы', async () => {
    const { s, from } = await opened('Описание', markedWorld(''));

    expect(s.since(from)).toHaveLength(1);
    expect(s.body()).not.toContain(markedAbove);
    expect(s.body()).not.toContain(markedLong);
  });

  test('значение из одних пробелов — пустое: вопрос прежний', async () => {
    const empty = await opened('Описание', markedWorld(''));
    const { s, from } = await opened('Описание', markedWorld('  \n '));

    expect(s.since(from)).toHaveLength(1);
    expect(s.body()).toBe(empty.s.body());
  });

  test('предел блока — сообщения без кнопок, а не с кнопками', async () => {
    const { capabilities } = MemoryMessenger.editing();
    const messenger = new MemoryMessenger({
      capabilities: {
        ...capabilities,
        textWithOptions: { max: 1200, unit: 'utf16' },
      },
    });
    const world = markedWorld('а'.repeat(1500));
    const { s, from } = await opened('Описание', world, messenger);

    expect(s.since(from)).toHaveLength(2);
    expect(s.body()).toContain(markedAbove);
  });

  test('шаг после вида со следом в истории: след из места снят', async () => {
    const s = sceneOf({ history: 'address' });
    await s.enter();
    expect(s.conversation.snapshot().screen?.history).toBeDefined();

    await s.press('Описание');

    expect(s.conversation.snapshot().screen?.history).toBeUndefined();
  });

  test('ответ цитатой на блок прежнего текста — не чужой', async () => {
    const { s } = await opened('Описание', markedWorld(PRIOR));
    const handle = s.shown().at(-2)?.handle;

    await s.text('новое', undefined, handle);

    expect(s.world.about).toBe('новое');
  });

  test.each([
    [4096, true],
    [4097, false],
  ])('%d знаков: блок шлётся — %j', async (length, fits) => {
    const source = 'а'.repeat(length);
    const { s, from } = await opened('Описание', markedWorld(source));

    expect(s.since(from)).toHaveLength(fits ? 2 : 1);
    // Длинный блок и не пробуется: ни отказа мессенджера, ни обрезки.
    const ops = s.messenger.journal.slice(from).map((entry) => entry.op);
    expect(ops).not.toContain('undelivered');
    expect(s.body()).toContain(fits ? markedAbove : markedLong);
    expect(s.body()).not.toContain('ааа');
  });

  test('отказ по длине: блоком приходит присланный текст', async () => {
    const { s } = await opened('Кратко');
    const sent = `**${'а'.repeat(SHORT_MAX)}**`;
    const from = s.mark();

    await s.text('а', sent);

    const messages = s.since(from);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.text).toEqual(block(sent));
    expect(s.body()).toContain(markedAbove);
    expect(s.world.calls).toEqual([]);
  });

  test('первый текст основного действия с отказом — ответ замечанием, мастера нет', async () => {
    const s = sceneOf();
    await s.enter();
    const from = s.mark();

    await s.text('а', 'а'.repeat(8001));

    expect(s.since(from)).toHaveLength(1);
    expect(s.draft()).toBeUndefined();
  });

  test('шаг назад и вперёд: блок перед вопросом поля, после других шагов остаётся', async () => {
    const { s } = await opened('Страница', markedWorld(PRIOR, 'Имя'));

    let from = s.mark();
    await s.press(next);
    expect(s.since(from).map((m) => m.text)[0]).toEqual(block(PRIOR));
    expect(s.since(from)).toHaveLength(2);
    expect(s.body()).toContain(markedAbove);
    expect(s.body()).not.toContain('Сейчас');

    from = s.mark();
    await s.press(prev);
    expect(s.since(from)).toHaveLength(1);
    expect(s.messenger.journal.slice(from).map((e) => e.op)).not.toContain(
      'edited',
    );
    expect(s.body()).toContain('Сейчас: Имя');

    from = s.mark();
    await s.press(next);
    expect(s.since(from)).toHaveLength(2);
  });

  test('мастер из нескольких полей: длинный прежний текст', async () => {
    const world = markedWorld('а'.repeat(4097), 'Имя');
    const { s } = await opened('Страница', world);

    const from = s.mark();
    await s.press(next);

    expect(s.since(from)).toHaveLength(1);
    expect(s.body()).toContain(markedLong);
    expect(s.body()).not.toContain('Сейчас');
  });

  test('итог показывает слова без знаков', async () => {
    const { s } = await opened('Страница', markedWorld(PRIOR, 'Имя'));

    await s.press(next);
    await s.press(next);

    expect(s.body()).toContain('О компании: Сайты и боты');
  });

  test('снимок посреди шага: по схеме, новая беседа принимает текст и справку', async () => {
    const world = markedWorld(PRIOR);
    const { s } = await opened('Описание', world);
    const snapshot = JSON.parse(JSON.stringify(s.conversation.snapshot()));
    expect(v.safeParse(ConversationSnapshotSchema, snapshot).success).toBe(
      true,
    );
    const ref = s.latest().message.options.at(-1)?.ref ?? '';

    const after = sceneOf({ world, messenger: s.messenger, snapshot });
    let from = after.mark();
    await after.conversation.receive({
      id: 'press-1',
      peer: PEER,
      sender: 'sender-a',
      kind: 'press',
      ref,
      press: 'p',
    });
    expect(PlainText.of(after.since(from)[0]?.text ?? [])).toContain(
      'Как оформить текст',
    );
    from = after.mark();
    await after.text('новое');

    expect(world.about).toBe('новое');
  });
});

/** Памятка, как её видит человек. */
const MEMO = [
  'Как оформить текст',
  '',
  'Выделяй слова прямо в мессенджере или ставь знаки:',
  '**жирный** — жирный',
  '*курсив* — курсив',
  '~~зачёркнутый~~ — зачёркнутый',
  '`код` — код',
  '[ссылка](https://example.com) — ссылка',
  '> цитата — ',
  'цитата',
  '',
  'Правишь прежний текст — знаки не трогай, меняй только слова.',
].join('\n');

describe('Conversation — справка «Как оформить»', () => {
  test('кнопка — у поля с меткой, последней', async () => {
    const { s } = await opened('Описание');

    expect(s.labels().at(-1)).toBe(format);
  });

  test('у поля без метки кнопки нет', async () => {
    const { s } = await opened('Страница');

    expect(s.labels()).not.toContain(format);
    await s.text('Имя');
    expect(s.labels().at(-1)).toBe(format);
  });

  test('памятка: знаки строчным кодом и то, как увидят люди', async () => {
    const { s } = await opened('Описание');
    const from = s.mark();

    await s.press(format);

    const [memo] = s.since(from);
    expect(s.since(from)).toHaveLength(1);
    expect(PlainText.of(memo?.text ?? [])).toBe(MEMO);
    expect(memo?.options).toEqual([]);
    expect(memo?.text).toContainEqual({
      text: '**жирный**',
      styles: ['code'],
    });
    expect(memo?.text).toContainEqual({ text: 'жирный', styles: ['bold'] });
    expect(memo?.text).toContainEqual({ text: 'цитата', styles: ['quote'] });
  });

  test('памятка ввод не прерывает: черновик тот же, текст идёт полю', async () => {
    const { s } = await opened('Описание', markedWorld(PRIOR));
    const draft = s.draft();

    const from = s.mark();

    await s.press(format);

    // Вопрос на месте и с кнопками: памятка — отдельным сообщением.
    const ops = s.messenger.journal.slice(from).map((entry) => entry.op);
    expect(ops).toEqual(['sent', 'answered']);
    expect(s.draft()).toEqual(draft);
    await s.text('новое');
    expect(s.world.about).toBe('новое');
  });

  test('кнопок мало — справка уходит первой', async () => {
    const { capabilities } = MemoryMessenger.editing();
    const messenger = new MemoryMessenger({
      capabilities: {
        ...capabilities,
        options: { ...capabilities.options, max: 3 },
      },
    });
    const s = sceneOf({ world: markedWorld(PRIOR, 'Имя'), messenger });
    await s.enter();
    await s.press('Ещё');
    await s.press('Страница');

    await s.press(next);

    expect(s.labels()).not.toContain(format);
    expect(s.labels()).toContain(next);
  });
});

describe('Мастер с меткой — тексты и лимиты', () => {
  test('тексты справки и правки — на «ты»', () => {
    expect(format).toBe('Как оформить');
    expect(markedAbove).toBe(
      'Прежний текст — выше. Скопируй его, поправь слова и пришли обратно.',
    );
    expect(markedLong).toBe(
      'Прежний текст длиннее одного сообщения, показать его для правки не могу. Пришли новый целиком.',
    );
  });

  test.each([1, 2])(
    'CH-01: поле с меткой и пределом 4096 — сообщения в лимитах (%d поля)',
    (count) => {
      const about = v.pipe(
        v.string(),
        v.maxLength(4096),
        v.title('Текст'),
        fieldMarked(),
      );
      const input = new ActionInput(
        count === 1
          ? v.object({ about })
          : v.object({ about, title: v.pipe(v.string(), v.title('Имя')) }),
      );
      const form = InputForm.of(input, {
        fields: input.fields(),
        timeZone: 'Asia/Oral',
      });
      form.enter('about', 'а'.repeat(4096));
      const { capabilities } = MemoryMessenger.editing();

      const messages = new WizardPreview(capabilities).messages(form, {
        locale: 'ru-RU',
        timeZone: 'Asia/Oral',
      });

      const fit = new MessageFit(capabilities);
      expect(messages.length).toBeGreaterThan(0);
      for (const { message } of messages) {
        expect(fit.message(message).cuts).toEqual([]);
      }
    },
  );
});
