import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync } from 'node:fs';
import type { Logger } from 'dmg-core/app';
import { TelegramEntry } from '../../../../packages/example/src/runners/web-app/sign-in/telegram-entry';

// Журнал пробы: время, исход входа, род устройства и браузера. Имени, ника, id,
// кода, токенов, cookie и адресов со строкой запроса здесь нет: пишутся только
// свои слова и перечисленные поля.

/** Род устройства и браузера по `User-Agent`; самой строки журнал не хранит. */
export const kindOf = (agent: string | null): string => {
  const text = agent ?? '';
  const iphone = /iPhone|iPad|iPod/.test(text);
  const device = iphone
    ? 'iPhone'
    : /Android/.test(text)
      ? 'Android'
      : 'другое';
  const browser = /Telegram/i.test(text)
    ? 'Telegram'
    : /CriOS\/|Chrome\//.test(text)
      ? 'Chrome'
      : iphone && !/Version\//.test(text)
        ? 'без Version/'
        : /Version\/.*Safari\//.test(text)
          ? 'Safari'
          : 'другой';
  return `${device} · ${browser}`;
};

const caller = new AsyncLocalStorage<string>();

// Сервер страницы запросов наружу не показывает, а исход входа пишет изнутри
// обмена. Род клиента доносится до той строки обёрткой двух методов входа;
// сами они не меняются.
const { enter, back } = TelegramEntry.prototype;
let journal: ((line: string) => void) | undefined;

TelegramEntry.prototype.enter = function (request, from) {
  journal?.(`уход в Telegram · ${kindOf(request.headers.get('user-agent'))}`);
  return enter.call(this, request, from);
};
TelegramEntry.prototype.back = function (request) {
  return caller.run(kindOf(request.headers.get('user-agent')), () =>
    back.call(this, request),
  );
};

/** Строка с местным временем — в файл и в консоль. */
export const openJournal = (
  file: string,
  print: (line: string) => void,
): ((line: string) => void) => {
  journal = (line) => {
    const stamped = `${new Date().toLocaleString('sv-SE')} · ${line}`;
    appendFileSync(file, `${stamped}\n`, { mode: 0o600 });
    print(stamped);
  };
  return journal;
};

/** Обёртки входа остаются в процессе, но больше никуда не пишут. */
export const closeJournal = (): void => {
  journal = undefined;
};

/**
 * Логгер каркаса и приложения. От входа — исход и шаг; от прочих — только
 * источник: в тексте и полях чужих строк бывают личные данные.
 */
export const journalLogger = (write: (line: string) => void): Logger => {
  const other = (level: string) => (source: string) =>
    write(`${level}: ${source}`);
  const signIn = (meta: Record<string, unknown> | undefined): void => {
    const step = typeof meta?.step === 'string' ? ` (${meta.step})` : '';
    const error = typeof meta?.error === 'string' ? ` ${meta.error}` : '';
    write(
      `вход: ${String(meta?.why)}${step}${error} · ${caller.getStore() ?? 'неизвестно'}`,
    );
  };
  const entry =
    (rest: (source: string) => void) =>
    (source: string, _: string, meta?: Record<string, unknown>) => {
      if (source === 'sign-in' && meta?.why !== undefined) signIn(meta);
      else rest(source);
    };
  return {
    debug: () => {},
    info: entry(() => {}),
    warn: entry(other('предупреждение')),
    error: entry(other('ошибка')),
  };
};
