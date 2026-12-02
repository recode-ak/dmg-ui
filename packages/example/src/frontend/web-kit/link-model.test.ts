import { describe, expect, test } from 'bun:test';
import { LinkModels } from './link-model';

// Модель ссылки в теле экрана на DOM (D-UI-142, web — контракт представления):
// ссылка рисуется `<a href>` только по безопасному адресу `ExternalUrl`;
// небезопасный — просто подпись текстом, без ключа `href`. Модель — данные
// JSON; сборкой DOM занимается клиент.

const LABEL = 'Страница пользователя';

describe('LinkModels.of', () => {
  test.each([
    ['https', 'https://example.org/users/1'],
    ['http', 'http://example.org/users/1'],
    ['запрос и якорь', 'https://example.org/users/1?tab=tasks#top'],
  ])('безопасный адрес (%s) — подпись и href', (_, url) => {
    expect(LinkModels.of(LABEL, url)).toStrictEqual({
      label: LABEL,
      href: url,
    });
  });

  test.each([
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,x'],
    ['file:', 'file:///etc/passwd'],
    ['tg: — в браузере не открывается', 'tg://resolve?domain=u7_school_bot'],
    ['userinfo', 'https://example.org@evil.example/'],
    ['пробел', 'https://example.org/a b'],
    ['пустая строка', ''],
  ])('небезопасный адрес (%s) — только подпись, ключа href нет', (_, url) => {
    const model = LinkModels.of(LABEL, url);

    expect(model).toStrictEqual({ label: LABEL });
    expect(model).not.toHaveProperty('href');
  });

  test('модель — данные JSON: круг через JSON без потерь', () => {
    const safe = LinkModels.of(LABEL, 'https://example.org/users/1');
    const unsafe = LinkModels.of(LABEL, 'javascript:x');

    expect(JSON.parse(JSON.stringify(safe))).toStrictEqual(safe);
    expect(JSON.parse(JSON.stringify(unsafe))).toStrictEqual(unsafe);
  });
});
