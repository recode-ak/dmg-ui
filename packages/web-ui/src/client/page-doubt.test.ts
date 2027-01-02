import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError } from 'dmg-core';
import { FORM_TEXTS, RefusalText } from 'dmg-ui';
import { PAGE_NOTES } from './page-client.const';
import { doubted } from './page-doubt';
import { PageWords } from './page-words';

const { unsure, check, stillRunning, superseded } = FORM_TEXTS;
const texts = new RefusalText([]);
const refusal = (error: DomainError) => texts.of(error);
const conflict = (reason: 'input' | 'executed' | 'in_progress') =>
  refusal(CoreErrors.REQUEST_CONFLICT.make({ requestId: 'r-1', reason }));
const silent = refusal(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 's' }));

describe('doubted — слова, когда действие могло записаться', () => {
  test('сервис не ответил: сомнение и где проверить, без текста отказа', () => {
    const words = `${unsure} ${check}`;
    expect(doubted(silent)).toMatchObject({
      note: words,
      doubt: { check: words },
    });
  });

  test('прошлая отправка ещё идёт и ключ занят другим входом — свои слова', () => {
    expect(doubted(conflict('in_progress'))?.note).toBe(
      `${stillRunning} ${check}`,
    );
    expect(doubted(conflict('input'))?.note).toBe(superseded);
  });

  test('исход известен — сомнения нет', () => {
    expect(doubted(conflict('executed'))).toBeUndefined();
    const guest = CoreErrors.UNAUTHORIZED.make({ callerKind: 'person' });
    expect(doubted(refusal(guest))).toBeUndefined();
  });
});

describe('unchecked — проверить не удалось', () => {
  const words = PageWords.of(doubted(conflict('input')), 1);

  test('причины нет, те же слова; повтор текст не копит', () => {
    const once = words.unchecked(2, 3);
    expect(once.note).toBe(`Проверить не получилось. ${superseded}`);
    expect(once.unchecked(4, 5).note).toBe(once.note);
  });
});

describe('два сомнения об одном деле', () => {
  const DEED = 'Создать задачу';
  const first = { ...doubted(silent, 'первое'), deed: DEED };

  test('свежее сомнение без причины прячет «Прошлое нажатие» о том же деле', () => {
    const words = PageWords.of(first, 1)
      .settled({ at: 5, key: 'второе', deed: DEED }, undefined, 6)
      .say({ ...doubted(silent, 'третье'), deed: DEED, at: 7 });

    expect(words.note).toBe(`«${DEED}». ${PAGE_NOTES.unconfirmed}`);
  });

  test('константы, которые код сравнивает, различимы', () => {
    const { unconfirmed, earlierPress, stale, done, skipped, unread } =
      PAGE_NOTES;
    const compared = [unconfirmed, earlierPress, stale, done, skipped, unread];

    expect(new Set(compared).size).toBe(compared.length);
  });
});
