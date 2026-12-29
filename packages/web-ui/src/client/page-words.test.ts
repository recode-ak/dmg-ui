import { describe, expect, test } from 'bun:test';
import { FORM_TEXTS } from 'dmg-ui';
import { PAGE_NOTES } from './page-client.const';
import {
  CONFLICT,
  DONE,
  DONE_UNREAD,
  lasting,
  PageWords,
  UNREAD,
} from './page-words';
import type { PageSaid } from './page-words.types';

// Таблица слов области: что говорит каждое событие и что от сказанного
// остаётся после чтения, обрыва, «Повторить», жеста и «Проверить».

const { unconfirmed, earlier, done, unread } = PAGE_NOTES;
const { conflict, superseded, unsure, check } = FORM_TEXTS;
const ASK = `${unsure} ${check}`;

/** Сомнения — как их скажет `page-doubt.ts`; его слова проверяет он сам. */
const silent = (key: string): PageSaid => ({
  note: `Сервис молчит. ${ASK}`,
  next: `Сервис молчит. ${ASK}`,
  lost: unconfirmed,
  doubt: { key, check: ASK },
});
const taken = (key: string): PageSaid => ({
  ...lasting(superseded),
  offline: PAGE_NOTES.unconfirmedOffline,
  doubt: { key, check: superseded, unsaved: true },
});
const SILENT = silent('первое');
const TAKEN = taken('первое');
const CUT: PageSaid = {
  ...lasting(unconfirmed),
  offline: PAGE_NOTES.interrupted,
  doubt: { key: 'первое', check: unconfirmed },
};
const DENIED = lasting('Нет доступа');
const PASSING: PageSaid = { note: PAGE_NOTES.unavailable, passing: true };

/** Сказано в 10. */
const of = (said: PageSaid) => PageWords.of(said, 10);

describe('PageWords — что становится со словом', () => {
  // Столбцы: сейчас | связь пропала | …и экран прочитан | экран прочитан |
  // не прочитан | …и открыт повтором и прочитан | отказ приложения.
  test.each([
    [
      'отказ',
      DENIED,
      ['Нет доступа', 'Нет доступа', 'Нет доступа', 'Нет доступа'],
      ['Нет доступа', 'Нет доступа', 'Нет доступа'],
    ],
    [
      'мимолётное',
      PASSING,
      [PASSING.note, PASSING.note, undefined, undefined],
      [undefined, undefined, undefined],
    ],
    [
      'конфликт версий',
      CONFLICT,
      [undefined, PAGE_NOTES.conflictOffline, conflict, conflict],
      [PAGE_NOTES.unsaved, PAGE_NOTES.unsaved, PAGE_NOTES.unsaved],
    ],
    [
      'выполнено, экран читается',
      DONE_UNREAD,
      [undefined, done, undefined, undefined],
      [unread, done, unread],
    ],
    [
      'выполнено, экран не прочитан',
      UNREAD,
      [unread, unread, done, done],
      [unread, done, unread],
    ],
    [
      'выполнено, показан экран без него',
      DONE,
      [done, done, done, done],
      [unread, done, unread],
    ],
    [
      'могло записаться',
      SILENT,
      [SILENT.note, SILENT.note, unconfirmed, SILENT.note],
      [unconfirmed, unconfirmed, undefined],
    ],
    [
      'не записано, а прошлая могла',
      TAKEN,
      [superseded, PAGE_NOTES.unconfirmedOffline, superseded, superseded],
      [superseded, superseded, undefined],
    ],
    [
      'прервано обрывом',
      CUT,
      [unconfirmed, PAGE_NOTES.interrupted, unconfirmed, unconfirmed],
      [unconfirmed, unconfirmed, undefined],
    ],
  ] as const)('%s', (_, said, [now, cut, back, read], [lost, again, no]) => {
    const words = of(said);
    expect(words.note).toBe(now as string);
    expect(words.broken(20).note).toBe(cut as string);
    expect(words.broken(20).read(30).note).toBe(back as string);
    expect(words.read(20).note).toBe(read as string);
    expect(words.unread(20).note).toBe(lost as string);
    expect(words.unread(20).reopened(30).read(40).note).toBe(again as string);
    expect(words.refused(20).note).toBe(no as string);
  });

  test('не прочитан, а потом прочитан — то, что говорит повтор', () => {
    expect(of(DONE_UNREAD).unread(20).read(30).note).toBe(done);
  });

  test('конфликт показан, затем обрыв — слова «без связи» не возвращаются', () => {
    expect(of(CONFLICT).read(20).broken(30).note).toBe(conflict);
  });

  test('чтение прервано — сказано сейчас, следующее чтение говорит своё', () => {
    const kept = of(CONFLICT).kept(20);
    expect(kept.note).toBe(PAGE_NOTES.unsaved);
    expect(kept.read(30).note).toBe(conflict);
  });

  test('вопрос и устаревание — сказанные последними', () => {
    const question = (label: string): PageSaid => ({
      confirm: { action: 'a', label, input: {}, revision: 1 } as never,
    });
    const asked = of(question('Первый?')).say({
      ...question('Второй?'),
      at: 20,
    });
    expect(asked.confirm?.label).toBe('Второй?');
    const stale = of({ note: 'а', stale: 'offline' }).say({
      at: 20,
      note: 'б',
      stale: 'revision',
    });
    expect(stale.stale).toBe('revision');
  });

  test('чтение снимает вопрос и устаревание, замечания остаются', () => {
    const issues = [{ field: 'title', text: 'Пусто' }];
    expect(of({ issues }).read(20).issues).toEqual(issues);
    const confirm = { action: 'a', label: 'Да?', input: {}, revision: 1 };
    expect(of({ confirm } as PageSaid).read(20).confirm).toBeUndefined();
    const stale = of({ note: PAGE_NOTES.stale, stale: 'revision' });
    expect(stale.stale).toBe('revision');
    expect(stale.read(20).stale).toBeUndefined();
  });
});

describe('PageWords — что снимает жест', () => {
  const kept = { at: 5, key: 'второе' };
  const seen = { at: 15, key: 'второе' };

  test('сказанное до нажатия снято, сказанное после — нет', () => {
    expect(of(DENIED).settled(seen).note).toBeUndefined();
    expect(of(DENIED).chosen(seen).note).toBeUndefined();
    expect(of(DENIED).settled(kept).note).toBe('Нет доступа');
    expect(of(DENIED).chosen(kept).note).toBe('Нет доступа');
  });

  test('мимолётное снимает любой исход', () => {
    expect(PageWords.of(PASSING, 0).settled({ at: 1 }).note).toBeUndefined();
  });

  test('мимолётное снимает и «Проверить», даже сказанное после нажатия', () => {
    const late = of(DENIED).say({ ...PASSING, passing: true, at: 18 });
    expect(late.pressed(15).note).toBeUndefined();
  });

  test('ещё не показанное жест не снимает; показанное — следующий', () => {
    const words = of(CONFLICT).settled(seen);
    const shown = words.read(20);
    expect(shown.note).toBe(conflict);
    expect(shown.settled(seen).note).toBe(conflict);
    expect(shown.settled({ at: 25 }).note).toBeUndefined();
  });

  test('сомнение: другое действие и выбор не снимают, удача того же — снимает', () => {
    const words = of(SILENT);
    expect(words.chosen(seen).note).toBe(SILENT.note);
    expect(words.settled(seen).note).toBe(earlier);
    expect(words.settled(seen).doubted).toBe(true);
    const same = { at: 15, key: 'первое' };
    expect(words.settled(same).doubted).toBe(true);
    expect(words.settled({ ...same, done: true }).doubted).toBe(false);
  });

  test('то же снова могло записаться — слова одни, последние', () => {
    const again = of(SILENT).settled({ at: 15, key: 'первое' }, TAKEN, 20);
    expect(again.note).toBe(superseded);
  });

  test('то же снова молчит — о нём всё целиком, а не «отправленное раньше»', () => {
    const again = of(SILENT).settled(
      { at: 15, key: 'первое' },
      silent('первое'),
      20,
    );
    expect(again.note).toBe(SILENT.note);
  });

  test('«эта не записана, а прошлая могла» поверх сомнения с другим входом — целиком', () => {
    const next = of(SILENT).settled(seen, taken('второе'), 20);
    expect(next.note).toBe(superseded);
    expect(next.settled({ at: 15 }).note).toBe(superseded);
    expect(next.settled({ at: 25 }).note).toBe(earlier);
  });

  test('отказ и сомнение — вместе, сомнение последним', () => {
    expect(of(SILENT).settled(seen, DENIED, 20).note).toBe(
      `Нет доступа. ${earlier}`,
    );
    expect(of(DENIED).settled(kept, SILENT, 20).note).toBe(
      `Нет доступа. ${SILENT.note}`,
    );
  });

  test('не исполненное из очереди: поверх нового действие — своими словами, выбор молчит', () => {
    const skipped: PageSaid = { ...PASSING, skipped: true };
    expect(of(UNREAD).settled(kept, skipped, 20).note).toBe(
      `${unread}. ${PAGE_NOTES.skipped}`,
    );
    expect(of(UNREAD).chosen(kept, skipped, 20).note).toBe(unread);
    expect(PageWords.NONE.settled(kept, skipped, 20).note).toBe(
      PAGE_NOTES.unavailable,
    );
    expect(of(UNREAD).chosen(seen, skipped, 20).note).toBe(
      PAGE_NOTES.unavailable,
    );
  });
});

describe('PageWords — «Проверить», нажатое в 15', () => {
  test('прочитано: «Обновлено», вопрос цел до следующего жеста', () => {
    const words = of(SILENT).checked(15, 20);
    expect([words.note, words.doubted]).toEqual([PAGE_NOTES.checked, true]);
    expect(words.checked(25, 30).note).toBe(PAGE_NOTES.checked);
    expect(words.chosen({ at: 25 }).doubted).toBe(false);
    expect(words.chosen({ at: 18 }).doubted).toBe(true);
  });

  test('не прочитано: почему и прежние слова; потом то же сомнение', () => {
    const words = of(SILENT).unchecked(15, 20, 'Сервис молчит.');
    expect(words.note).toStartWith('Проверить не удалось: Сервис молчит. ');
    expect(words.chosen({ at: 25 }).doubted).toBe(true);
    expect(
      words.checked(25, 30).unchecked(35, 40).chosen({ at: 45 }).doubted,
    ).toBe(true);
  });

  test('сказанное, пока читалось, не тронуто; увиденное до нажатия снято', () => {
    const late = of(DENIED).say({ ...SILENT, at: 18 });
    expect(late.checked(15, 20).note).toBe(SILENT.note);
    expect(late.unchecked(15, 20).note).toBe(`Нет доступа. ${SILENT.note}`);
    expect(late.pressed(15).note).toBe(SILENT.note);
  });

  test('отказ приложения закрывает только начатое раньше чтения', () => {
    expect(of(SILENT).refused(20, 15).doubted).toBe(false);
    expect(of(SILENT).refused(20, 5).doubted).toBe(true);
  });
});
