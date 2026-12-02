import { describe, expect, test } from 'bun:test';
import { ExternalUrl } from './external-url';

// Адрес кнопки-ссылки (D-UI-142): нейтральная проверка ядра, годная любому
// каналу. Безопасен только `http`/`https` с непустым хостом, без пробелов и
// управляющих знаков, без `userinfo` (`https://t.me@evil` ведёт на `evil`, а
// читается как `t.me`). Предел длины — возможность мессенджера
// (`capabilities.links.url`), не этого класса. Проверка не бросает: плохой
// адрес из окружения — значение `false`, а не падение экрана.

describe('ExternalUrl.isSafe — безопасные адреса', () => {
  test.each([
    ['https', 'https://example.org'],
    ['http', 'http://example.org'],
    ['путь, запрос и якорь', 'https://example.org/a/b?x=1&y=2#top'],
    ['порт', 'https://example.org:8443/path'],
    ['поддомен и дефис', 'https://sub-domain.example.org/'],
    ['IPv4 с портом', 'http://127.0.0.1:3000/health'],
    ['схема в верхнем регистре', 'HTTPS://example.org/path'],
    ['ссылка-приглашение Telegram', 'https://t.me/+AbCd_123-xyz'],
    ['«@» в пути — не userinfo', 'https://example.org/users/@anna'],
    ['«@» в запросе — не userinfo', 'https://example.org/?mail=a@b.kz'],
    ['«@» в якоре — не userinfo', 'https://example.org/#a@b'],
    ['процентное кодирование', 'https://example.org/%D0%B3%D1%80%D1%83%D0%BF'],
  ])('%s — безопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(true);
  });
});

describe('ExternalUrl.isSafe — опасные адреса', () => {
  test.each([
    ['javascript:', 'javascript:alert(1)'],
    ['javascript: в верхнем регистре', 'JAVASCRIPT:alert(1)'],
    ['javascript: с пробелом перед схемой', ' javascript:alert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['file:', 'file:///etc/passwd'],
    ['ftp:', 'ftp://example.org/file'],
    ['vbscript:', 'vbscript:msgbox(1)'],
    ['tg: — решает мессенджер, не ядро', 'tg://resolve?domain=u7_school_bot'],
    ['mailto:', 'mailto:anna@example.org'],
    ['без схемы', 'example.org/path'],
    ['без схемы, с «//»', '//example.org/path'],
    ['схема без «//»', 'https:example.org'],
    ['пустая строка', ''],
    ['только пробелы', '   '],
  ])('%s — небезопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(false);
  });

  test.each([
    ['логин в адресе', 'https://user@example.org'],
    ['логин и пароль', 'https://user:secret@example.org/path'],
    ['пустой логин', 'https://@example.org'],
    ['знакомый хост вместо логина', 'https://t.me@evil.example'],
    ['знакомый хост и порт вместо логина', 'https://t.me:443@evil.example/x'],
  ])('%s — userinfo, небезопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(false);
  });

  test.each([
    ['пустой хост', 'https://'],
    ['пустой хост перед путём', 'https:///path'],
    ['пустой хост перед портом', 'https://:8080/path'],
    ['пустой хост перед запросом', 'https://?x=1'],
  ])('%s — небезопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(false);
  });

  test.each([
    ['пробел в пути', 'https://example.org/a b'],
    ['пробел в хосте', 'https://exa mple.org/'],
    ['пробел в конце', 'https://example.org/ '],
    ['пробел в начале', ' https://example.org/'],
    ['перевод строки', 'https://example.org/a\nb'],
    ['перевод строки в конце', 'https://example.org/\n'],
    ['табуляция', 'https://example.org/\ta'],
    ['возврат каретки', 'https://example.org/\r'],
    ['нулевой знак', 'https://example.org/\u0000'],
    ['управляющий знак DEL', 'https://example.org/\u007f'],
    ['управляющий знак C1', 'https://example.org/\u0085'],
  ])('%s — небезопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(false);
  });

  test.each([
    ['обратная косая вместо прямой', 'https:\\\\example.org'],
    ['обратная косая в пути', 'https://example.org\\@evil.example'],
    ['обратная косая после схемы', 'https:/\\example.org'],
  ])('%s — небезопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(false);
  });
});

describe('ExternalUrl.isSafe — подмена букв хоста и невидимые знаки', () => {
  test.each([
    ['кириллическая «е» в хосте', 'https://t.m\u0435/x'],
    ['кириллица в хосте', 'https://\u0430pple.com/'],
    ['невидимый U+3164 в хосте', 'https://t.me\u3164.evil.example/'],
    ['невидимый U+FFA0 в хосте', 'https://t.m\uFFA0e/'],
    ['одиночный суррогат в хосте', 'https://t\uD800me/'],
    ['одиночный суррогат в пути', 'https://t.me/\uD800'],
    ['неприсвоенный знак U+0378 в пути', 'https://example.org/\u0378'],
    ['частный знак U+E000 в хосте', 'https://t\uE000me/'],
    ['порт больше 65535', 'https://example.org:99999999/'],
    ['порт 65536', 'https://example.org:65536/'],
    ['порт 0', 'https://example.org:0/'],
    ['пустая метка хоста', 'https://a..b/'],
    ['завершающая точка в хосте', 'https://a.b./'],
  ])('%s — небезопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(false);
  });

  test.each([
    ['IDN через xn--', 'https://xn--80ak6aa92e.com/'],
    ['порт 1', 'https://example.org:1/'],
    ['порт 65535', 'https://example.org:65535/'],
    ['IPv6 с портом', 'http://[2001:db8::1]:3000/'],
  ])('%s — безопасен', (_, url) => {
    expect(ExternalUrl.isSafe(url)).toBe(true);
  });
});
