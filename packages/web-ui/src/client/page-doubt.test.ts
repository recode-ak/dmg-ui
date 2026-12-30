import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError } from 'dmg-core';
import { FORM_TEXTS, RefusalText } from 'dmg-ui';
import { doubted } from './page-doubt';
import { PageWords } from './page-words';

const { unsure, check, stillRunning, superseded } = FORM_TEXTS;
const texts = new RefusalText([]);
const refusal = (error: DomainError) => texts.of(error);
const conflict = (reason: 'input' | 'executed' | 'in_progress') =>
  refusal(CoreErrors.REQUEST_CONFLICT.make({ requestId: 'r-1', reason }));
const silent = refusal(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 's' }));

describe('doubted — слова, когда действие могло записаться', () => {
  test('сервис не ответил: текст отказа, сомнение и где проверить', () => {
    const words = `${unsure} ${check}`;
    expect(doubted(silent, false)).toMatchObject({
      note: `${silent.text}. ${words}`,
      doubt: { check: words },
    });
  });

  test('текст уже у поля — в заметке только сомнение', () => {
    expect(doubted(silent, true)?.note).toBe(`${unsure} ${check}`);
  });

  test('прошлая отправка ещё идёт и ключ занят другим входом — свои слова', () => {
    expect(doubted(conflict('in_progress'), false)?.note).toBe(
      `${stillRunning} ${check}`,
    );
    expect(doubted(conflict('input'), false)?.note).toBe(superseded);
  });

  test('исход известен — сомнения нет', () => {
    expect(doubted(conflict('executed'), false)).toBeUndefined();
    const guest = CoreErrors.UNAUTHORIZED.make({ callerKind: 'person' });
    expect(doubted(refusal(guest), false)).toBeUndefined();
  });
});

describe('unchecked — проверить не удалось', () => {
  const words = PageWords.of(doubted(conflict('input'), false), 1);

  test('причина и те же слова; повтор текст не копит', () => {
    const once = words.unchecked(2, 3, 'Сервис молчит.');
    expect(once.note).toBe(
      `Проверить не удалось: Сервис молчит. ${superseded}`,
    );
    expect(once.unchecked(4, 5, 'Сервис молчит').note).toBe(once.note);
  });

  test('вышел срок — причины нет', () => {
    expect(words.unchecked(2, 3).note).toBe(
      `Проверить не удалось. ${superseded}`,
    );
  });
});
