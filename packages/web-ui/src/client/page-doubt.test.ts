import { describe, expect, test } from 'bun:test';
import { CoreErrors, type DomainError } from 'dmg-core';
import { FORM_TEXTS, RefusalText } from 'dmg-ui';
import { doubted, unchecked } from './page-doubt';

const { unsure, check, stillRunning, superseded } = FORM_TEXTS;
const texts = new RefusalText([]);
const refusal = (error: DomainError) => texts.of(error);
const conflict = (reason: 'input' | 'executed' | 'in_progress') =>
  refusal(CoreErrors.REQUEST_CONFLICT.make({ requestId: 'r-1', reason }));
const silent = refusal(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 's' }));

describe('doubted — слова, когда действие могло записаться', () => {
  test('сервис не ответил: текст отказа, сомнение и где проверить', () => {
    const words = `${unsure} ${check}`;
    expect(doubted(silent, false)).toEqual({
      note: `${silent.text}. ${words}`,
      check: words,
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
  test('причина и те же слова; повтор текст не копит', () => {
    const once = unchecked(superseded, 'Сервис молчит.');
    expect(once.note).toBe(
      `Проверить не удалось: Сервис молчит. ${superseded}`,
    );
    expect(unchecked(once.check, 'Сервис молчит')).toEqual(once);
  });

  test('причины нет — «Экран недоступен»', () => {
    expect(unchecked(superseded).note).toBe(
      `Проверить не удалось: Экран недоступен. ${superseded}`,
    );
  });
});
