import { describe, expect, test } from 'bun:test';
import { MemoryLogger } from 'dmg-core/testing';
import { MemoryMessenger } from '../../testing';
import type {
  Message,
  MessageLink,
  MessageOption,
} from '../message/message.types';
import { TextBuilder } from '../message/text-builder';
import { LimitedMessenger } from './limited-messenger';

// Страж лимитов и кнопки-ссылки (D-UI-142): адрес длиннее `links.url` —
// ссылка отброшена, подпись длиннее `options.label` — обрезана; оба разреза —
// `warn` с `limit: 'link'`, без адреса и подписи в записи. Лишние варианты
// из-за ссылок режутся прежним `error` (`options`).

const PEER = 'peer-a';

/** Подставной мессенджер с тесным лимитом адреса: 40 байт и подпись 20 знаков. */
const tight = () => {
  const { capabilities } = MemoryMessenger.editing();
  return new MemoryMessenger({
    capabilities: {
      ...capabilities,
      options: { max: 3, label: { max: 20, unit: 'grapheme' }, ref: 64 },
      links: { url: 40 },
    },
  });
};

const guarded = () => {
  const port = tight();
  const logger = new MemoryLogger();
  return { port, logger, guard: new LimitedMessenger({ port, logger }) };
};

const option = (n: number): MessageOption => ({
  ref: `r${n}`,
  label: `Вариант ${n}`,
});

const message = (
  options: readonly MessageOption[],
  links: readonly MessageLink[],
): Message => ({ kind: 'text', text: TextBuilder.of('Войди'), options, links });

const lastSent = (port: MemoryMessenger): Message => {
  const entry = port.journal.at(-1);
  if (entry === undefined || !('message' in entry) || !entry.message)
    throw new Error('в журнале нет сообщения');
  return entry.message;
};

describe('LimitedMessenger — ссылки', () => {
  test('ссылка в лимитах — сообщение уходит как есть, записей нет', async () => {
    const { port, logger, guard } = guarded();
    const link = { label: 'Войти в группу', url: 'https://example.org/join' };

    const delivered = await guard.show(PEER, message([option(1)], [link]));

    expect(delivered.ok).toBe(true);
    expect(lastSent(port).links).toEqual([link]);
    expect(logger.records).toEqual([]);
  });

  test('адрес длиннее links.url — ссылка отброшена, одна запись warn, сообщение доходит без неё', async () => {
    const { port, logger, guard } = guarded();
    const long = {
      label: 'Войти',
      url: `https://example.org/secret-${'z'.repeat(40)}`,
    };

    const delivered = await guard.show(PEER, message([option(1)], [long]));

    expect(delivered.ok).toBe(true);
    expect(lastSent(port)).not.toHaveProperty('links');
    expect(lastSent(port).options).toEqual([option(1)]);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      source: 'chat-ui',
      meta: {
        messenger: port.capabilities.name,
        operation: 'show',
        limit: 'link',
        unit: 'utf8',
        max: 40,
        index: 0,
      },
    });
  });

  test('подпись ссылки длиннее options.label — обрезана, одна запись warn с limit link', async () => {
    const { port, logger, guard } = guarded();
    const link = { label: 'д'.repeat(25), url: 'https://example.org/join' };

    await guard.show(PEER, message([], [link]));

    expect(lastSent(port).links).toEqual([
      { label: `${'д'.repeat(19)}…`, url: link.url },
    ]);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'warn',
      meta: { limit: 'link', unit: 'grapheme', max: 20, length: 25, index: 0 },
    });
  });

  test('ссылки вытесняют варианты: лишние варианты отброшены прежним error options, ссылка на месте', async () => {
    const { port, logger, guard } = guarded();
    const link = { label: 'Войти', url: 'https://example.org/join' };

    await guard.show(PEER, message([option(1), option(2), option(3)], [link]));

    expect(lastSent(port).options).toEqual([option(1), option(2)]);
    expect(lastSent(port).links).toEqual([link]);
    expect(logger.records).toHaveLength(1);
    expect(logger.records[0]).toMatchObject({
      level: 'error',
      meta: { limit: 'options', max: 3, length: 4 },
    });
  });

  test.each([
    ['show', (g: LimitedMessenger, m: Message) => g.show(PEER, m)],
    ['update', (g: LimitedMessenger, m: Message) => g.update(PEER, 'h0', m)],
    ['notify', (g: LimitedMessenger, m: Message) => g.notify(PEER, m)],
  ] as const)(
    'операция %s подгоняет ссылки и пишет разрез со своим именем',
    async (operation, call) => {
      const { logger, guard } = guarded();
      const long = {
        label: 'Войти',
        url: `https://example.org/${'a'.repeat(40)}`,
      };

      await call(guard, message([], [long]));

      expect(logger.records.map((r) => r.meta?.operation)).toEqual([operation]);
    },
  );

  test('в лог не идут ни адрес, ни подпись ссылки (ERR-07)', async () => {
    const { logger, guard } = guarded();
    const secret = {
      label: `zqlabel ${'д'.repeat(30)}`,
      url: `https://example.org/zqurl-${'a'.repeat(40)}`,
    };
    const trimmed = {
      label: `zqtrim ${'д'.repeat(30)}`,
      url: 'https://example.org/zqkeep',
    };

    await guard.show(PEER, message([], [secret, trimmed]));

    const logged = JSON.stringify(logger.records);
    expect(logged).not.toContain('zqlabel');
    expect(logged).not.toContain('zqurl');
    expect(logged).not.toContain('zqtrim');
    expect(logged).not.toContain('zqkeep');
    expect(logged).not.toContain('example.org');
  });
});
