import { describe, expect, test } from 'bun:test';
import { ok, UserCaller } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import type { Place } from 'dmg-ui';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleSubjectWire,
} from 'dmg-ui/example';
import {
  ApiAppDispatch,
  type PersonPlaces,
  type RecipientCallers,
  UiServer,
} from 'dmg-ui/server';
import { T0 } from 'dmg-ui/testing/fixtures';
import type { ServerMessage as ServerMsg } from '../wire/page-messages.types';
import { PageHost } from './page-host';
import { HOST_LOGS } from './page-server.const';

// `PageHost.renew`: контекст пересчитывается и уходит всем соединениям того же
// человека сообщением `context`; сбой пересчёта — контекст без субъекта.

const A = testUuid(1);
const B = testUuid(2);
const PLACE: Place = { locale: 'ru-RU', timeZone: 'Asia/Oral' };
const tmp = useTempDir('dmg-ui-page-host-renew-');

/** Права и сбои портов, меняемые по ходу сцены. */
class Rights {
  admin = false;
  broken: 'callers' | 'places' | 'wire' | 'not-json' | undefined;
  /** Пока задан, `resolve` ждёт `release()`. */
  private gate: Promise<void> | undefined;
  private open: () => void = () => {};

  hold(): void {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }

  release(): void {
    this.gate = undefined;
    this.open();
  }

  readonly callers: RecipientCallers<ExampleUser> = {
    resolve: async (uuid) => {
      if (this.broken === 'callers') throw new Error('страж-вызывающего');
      // Права читаются в начале запроса: поздний ответ несёт прежние.
      const admin = this.admin;
      await this.gate;
      return ok(
        new UserCaller<ExampleUser>({
          uuid,
          hasRole: (role) => role === 'admin' && admin,
        }),
      );
    },
  };

  readonly places: PersonPlaces = {
    place: async () => {
      if (this.broken === 'places') throw new Error('страж-места');
      return PLACE;
    },
  };

  readonly toWire = (subject: ExampleUser): unknown => {
    if (this.broken === 'wire') throw new Error('страж-перевода');
    if (this.broken === 'not-json') return { n: 1n };
    return exampleSubjectWire.toWire(subject);
  };
}

const world = () => {
  const rights = new Rights();
  const logger = new MemoryLogger();
  const context = { bus: new AwaitingBus(), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const host = new PageHost<ExampleUser>({
    app: ExamplePagesUiAppDef,
    server: new UiServer({
      app: ExamplePagesUiAppDef,
      set: ExampleUiSetDef,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    tokens: async (token) =>
      token === 'tA' ? A : token === 'tB' ? B : undefined,
    callers: rights.callers,
    places: rights.places,
    subjectToWire: rights.toWire,
    logger,
  });
  /** Соединение с разобранными строками сервера. */
  const open = async (token = 'tA') => {
    const messages: ServerMsg[] = [];
    const res = await host.connect(token, (text) =>
      messages.push(JSON.parse(text)),
    );
    if (!res.ok) throw new Error(`connect(${token}): ожидалось соединение`);
    return { messages, link: res.value };
  };
  return { rights, logger, host, open };
};

const rolesOf = (message: ServerMsg | undefined): unknown => {
  if (message?.kind !== 'hello' && message?.kind !== 'context') {
    return `не контекст: ${message?.kind}`;
  }
  const subject = message.context.subject as { roles: string[] } | undefined;
  return subject?.roles ?? 'без субъекта';
};

const contexts = (messages: ServerMsg[]) =>
  messages.filter((m) => m.kind === 'context');

describe('PageHost.renew', () => {
  test('context получают все соединения человека, чужие — нет; закрытое — ничего', async () => {
    const w = world();
    const first = await w.open();
    const second = await w.open();
    const closed = await w.open();
    const other = await w.open('tB');
    closed.link.close();

    w.rights.admin = true;
    await w.host.renew(A);

    for (const t of [first, second]) {
      expect(contexts(t.messages)).toHaveLength(1);
      expect(rolesOf(t.messages.at(-1))).toEqual(['admin']);
      expect(t.messages.at(-1)).toMatchObject({
        context: { locale: 'ru-RU', timeZone: 'Asia/Oral', readOnly: false },
      });
    }
    expect(contexts(other.messages)).toEqual([]);
    expect(contexts(closed.messages)).toEqual([]);
  });

  test('соединений нет — без действия', async () => {
    const w = world();

    await expect(w.host.renew(A)).resolves.toBeUndefined();
    expect(w.logger.records).toEqual([]);
  });

  test('два подряд — одно сообщение с последним состоянием, ждут оба', async () => {
    const w = world();
    const tab = await w.open();
    w.rights.hold();
    const done: string[] = [];

    const one = w.host.renew(A).then(() => done.push('one'));
    w.rights.admin = true;
    const two = w.host.renew(A).then(() => done.push('two'));
    await Bun.sleep(0);
    expect(done).toEqual([]);
    w.rights.release();
    await Promise.all([one, two]);

    expect(contexts(tab.messages)).toHaveLength(1);
    expect(rolesOf(tab.messages.at(-1))).toEqual(['admin']);
  });

  test('renew во время connect — hello уже с новыми правами', async () => {
    const w = world();
    w.rights.hold();
    const opening = w.open();
    await Bun.sleep(0);

    w.rights.admin = true;
    await w.host.renew(A);
    w.rights.release();
    const tab = await opening;

    expect(tab.messages).toHaveLength(1);
    expect(rolesOf(tab.messages[0])).toEqual(['admin']);
  });

  test.each([
    ['callers', HOST_LOGS.renew],
    ['places', HOST_LOGS.renew],
    ['wire', HOST_LOGS.subject],
    ['not-json', HOST_LOGS.subject],
  ] as const)(
    'бросок %s — context без субъекта, в логе нет текста броска',
    async (broken, log) => {
      const w = world();
      w.rights.admin = true;
      const tab = await w.open();

      w.rights.broken = broken;
      await w.host.renew(A);

      expect(contexts(tab.messages)).toEqual([
        {
          kind: 'context',
          context: {
            ...PLACE,
            delegate: false,
            readOnly: false,
          },
        },
      ]);
      expect(w.logger.records.filter((r) => r.level === 'error')).toMatchObject(
        [{ message: log }],
      );
      expect(JSON.stringify(w.logger.records)).not.toContain('страж');
    },
  );

  test('после сбоя следующий renew возвращает права', async () => {
    const w = world();
    w.rights.admin = true;
    const tab = await w.open();
    w.rights.broken = 'callers';
    await w.host.renew(A);

    w.rights.broken = undefined;
    await w.host.renew(A);

    expect(rolesOf(tab.messages.at(-1))).toEqual(['admin']);
  });
});
