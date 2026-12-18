import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import {
  CreateTaskUcDef,
  ExampleAppDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  NotificationCode,
  NotificationDef,
  PlugCode,
  PlugDef,
  PlugShow,
  ScreenCode,
  ScreenDef,
  SocketDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  AppChatViews,
  ChatViews,
  DIALOG_CHANNEL,
  type MessengerCapabilities,
  NotificationPresenter,
  ScreenPresenter,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';
import { ChatExamples, ExampleLimits, MemoryMessenger } from '../index';

// CH-01 по вкладам на хозяевах (D-UI-205): каждый пример вклада
// меряется на каждом хозяине его места — экране или уведомлении — в первом
// примере хозяина по схеме, где есть родитель пути места. Строка называет
// хозяина, его пример, вклад и пример вклада.

const EDITING = MemoryMessenger.editing().capabilities;

/** Тесный лимит текста и шага ввода — длинный заголовок вклада его не проходит. */
const TIGHT: MessengerCapabilities = {
  ...EDITING,
  name: 'memory-tight',
  text: { max: 40, unit: 'codePoint' },
  textWithOptions: { max: 40, unit: 'codePoint' },
};

const LONG_TITLE = 'Очень длинный заголовок раздела вклада';

const PartSocketDef = SocketDef.define({
  name: 'part',
  label: 'Раздел',
  description: 'Раздел хозяина от вклада.',
  given: v.object({ owner: v.string() }),
  texts: {
    title: { label: 'Заголовок', description: 'Строка.', required: true },
  },
  variants: 'any',
});

/** Экран-хозяин: разделы списком; первый пример не по схеме — его пропускают. */
const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Хозяин места списком.',
  reads: [],
  data: v.object({ parts: v.array(PlugShow.schema(PartSocketDef)) }),
  sockets: [{ socket: PartSocketDef, at: 'parts' }],
  examples: {
    broken: {
      label: 'Не по схеме',
      description: 'Пример не по схеме.',
      params: {},
      data: { parts: 'x' },
    },
    empty: {
      label: 'Пусто',
      description: 'Разделов нет.',
      params: {},
      data: { parts: [] },
    },
  },
});

/** Экран-хозяин без примера с родителем пути — не меряется. */
const LonelyScreenDef = ScreenDef.define({
  name: 'lonely',
  label: 'Одинокий',
  description: 'Хозяин без примера с путём места.',
  reads: [],
  data: v.object({
    box: v.optional(
      v.object({ part: v.optional(PlugShow.schema(PartSocketDef)) }),
    ),
  }),
  sockets: [{ socket: PartSocketDef, at: 'box.part' }],
  examples: {
    bare: {
      label: 'Без коробки',
      description: 'Родителя пути нет.',
      params: {},
      data: {},
    },
  },
});

/** Уведомление-хозяин: раздел одним показом. */
const PingNotificationDef = NotificationDef.define({
  name: 'ping',
  label: 'Напоминание',
  description: 'Уведомление с разделом вклада.',
  event: TaskEvents.assigned,
  recipients: { from: 'payload', fields: ['assigneeId'] },
  reads: [],
  data: v.object({
    text: v.string(),
    part: v.optional(PlugShow.schema(PartSocketDef)),
  }),
  sockets: [{ socket: PartSocketDef, at: 'part' }],
  examples: {
    sample: {
      label: 'Пример',
      description: 'Без раздела.',
      data: { text: 'Дело' },
    },
  },
});

/** Вклад с примерами: длинный заголовок и решение с вводом названия. */
const LongPlugDef = PlugDef.define({
  name: 'long',
  label: 'Длинный',
  description: 'Вклад с длинным заголовком.',
  socket: PartSocketDef,
  key: 'long',
  reads: [],
  data: v.object({ title: v.string() }),
  texts: { title: '{title}' },
  variants: {
    rename: {
      label: 'Новая',
      description: 'Создаёт задачу.',
      effect: 'создаст задачу',
      uc: CreateTaskUcDef,
      fields: ['title'],
    },
  },
  examples: {
    wide: {
      label: 'Длинный',
      description: 'Заголовок длиннее лимита.',
      given: { owner: 'u-1' },
      data: { title: LONG_TITLE },
    },
    broken: {
      label: 'Не по схеме',
      description: 'Данные не по схеме — пропуск.',
      given: { owner: 'u-1' },
      data: { title: 1 },
    },
    badGiven: {
      label: 'given не по схеме',
      description: 'given не по схеме места — пропуск.',
      given: { owner: 1 },
      data: { title: 'Коротко' },
    },
    badTake: {
      label: 'take у места без take',
      description: 'take не по схеме места — пропуск.',
      given: { owner: 'u-1' },
      data: { title: 'Коротко' },
      take: { count: 1 },
    },
  },
});

/** Вклад без примеров — не меряется. */
const QuietPlugDef = PlugDef.define({
  name: 'quiet',
  label: 'Тихий',
  description: 'Вклад без примеров.',
  socket: PartSocketDef,
  key: 'quiet',
  reads: [],
  data: v.object({}),
  texts: { title: 'Тихий раздел' },
  variants: {},
});

const HostModuleDef = UiModuleDef.define({
  name: 'host',
  label: 'Хозяин',
  description: 'Экраны и уведомление с местом.',
  screens: [BoardScreenDef, LonelyScreenDef],
  stories: [],
  notifications: [PingNotificationDef],
  sockets: [PartSocketDef],
});

const GuestModuleDef = UiModuleDef.define({
  name: 'guest',
  label: 'Гость',
  description: 'Вклады в место хозяина.',
  screens: [],
  stories: [],
  plugs: [LongPlugDef, QuietPlugDef],
});

const PartUiSetDef = UiSetDef.define({
  name: 'partUi',
  label: 'Места и вклады',
  description: 'Хозяева места и вклады.',
  app: ExampleAppDef,
  modules: [HostModuleDef, GuestModuleDef],
});

const PartAppDef = UiAppDef.define({
  name: 'partChat',
  label: 'Места в мессенджере',
  description: 'Приложение теста.',
  set: PartUiSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  notifications: [PingNotificationDef],
  entries: {
    start: {
      label: 'Доска',
      description: 'Доска с начала.',
      address: BoardScreenDef.at({}),
    },
  },
});

class BoardScreenCode extends ScreenCode<typeof BoardScreenDef> {
  override async load() {
    return ok({ parts: [] });
  }
}

class LonelyScreenCode extends ScreenCode<typeof LonelyScreenDef> {
  override async load() {
    return ok({});
  }
}

class PingCode extends NotificationCode<typeof PingNotificationDef> {
  override async load() {
    return ok({ text: 'Дело' });
  }
}

class LongPlugCode extends PlugCode<typeof LongPlugDef> {
  override async load() {
    return undefined;
  }
}

class QuietPlugCode extends PlugCode<typeof QuietPlugDef> {
  override async load() {
    return undefined;
  }
}

const EXAMPLES = await ChatExamples.collect({
  set: PartUiSetDef,
  codes: AppCodeLoaders.ofSet(PartUiSetDef, [
    CodeLoaders.of(HostModuleDef, [
      CodeLoader.screen(BoardScreenDef, async () => new BoardScreenCode()),
      CodeLoader.screen(LonelyScreenDef, async () => new LonelyScreenCode()),
      CodeLoader.notification(PingNotificationDef, async () => new PingCode()),
    ]),
    CodeLoaders.of(GuestModuleDef, [
      CodeLoader.plug(LongPlugDef, async () => new LongPlugCode()),
      CodeLoader.plug(QuietPlugDef, async () => new QuietPlugCode()),
    ]),
  ]),
});

/** Заголовки разделов — строками текста хозяина. */
const titles = (
  parts: readonly { readonly texts: { readonly title?: string } }[],
) => parts.map((part) => part.texts.title ?? '').join('\n');

const views = AppChatViews.of(PartAppDef, [
  ChatViews.of(HostModuleDef, [
    ScreenPresenter.for(
      BoardScreenDef,
      ({ data }) => `Доска\n${titles(data?.parts ?? [])}`,
    ),
    ScreenPresenter.for(LonelyScreenDef, () => 'Одинокий'),
    NotificationPresenter.for(PingNotificationDef, ({ text, part }) =>
      [text, part?.texts.title ?? ''].join('\n'),
    ),
  ]),
]);

const LINES = new ExampleLimits(EXAMPLES).check(views, TIGHT);

describe('ChatExamples — примеры вкладов на хозяевах', () => {
  test('вклад × хозяин: первый пример хозяина по схеме с путём места; вклад без примеров и пример вклада не по схеме — без замера', () => {
    const samples = [...EXAMPLES.screens(), ...EXAMPLES.notifications()].map(
      ({ id, name, plug }) => [id, name, plug],
    );

    expect(samples).toEqual([
      ['partUi/host/board', 'empty', undefined],
      ['partUi/host/lonely', 'bare', undefined],
      ['partUi/host/board', 'empty', { plug: 'long', example: 'wide' }],
      ['partUi/host/ping', 'sample', undefined],
      ['partUi/host/ping', 'sample', { plug: 'long', example: 'wide' }],
    ]);
  });
});

describe('CH-01 — тексты вкладов на хозяевах', () => {
  test('экран-хозяин: строка с хозяином, его примером, вкладом и примером вклада', () => {
    expect(LINES).toContainEqual(
      expect.stringMatching(
        /^CH-01: приложение partChat: экран partUi\/host\/board, пример empty, вклад long, пример wide: сообщение 1 длиннее лимита textWithOptions \(\d+ из 40 codePoint\)$/,
      ),
    );
  });

  test('уведомление-хозяин: строка с хозяином, его примером, вкладом и примером вклада', () => {
    expect(LINES).toContainEqual(
      expect.stringMatching(
        /^CH-01: приложение partChat: уведомление partUi\/host\/ping, пример sample, вклад long, пример wide: /,
      ),
    );
  });

  test('без вклада — прежние строки: доска и уведомление без раздела в лимите', () => {
    expect(
      LINES.filter((line) => !line.includes(', вклад ')).filter(
        (line) => !line.includes('действие'),
      ),
    ).toEqual([]);
  });

  test('мастер варианта вклада с вводом — место называет вклад и пример', () => {
    const wizard = LINES.filter((line) =>
      line.includes('действие long.rename'),
    );

    expect(wizard.length).toBeGreaterThan(0);
    for (const line of wizard) {
      expect(line).toContain(
        'экран partUi/host/board, пример empty, вклад long, пример wide: действие long.rename',
      );
    }
  });

  test('текста примера вклада в строках нет (ERR-07)', () => {
    expect(LINES.join('\n')).not.toContain(LONG_TITLE);
  });
});
