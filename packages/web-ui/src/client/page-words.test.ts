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
import type { PageGesture, PageSaid } from './page-words.types';

// Таблица слов области: что говорит каждое событие и что от сказанного
// остаётся после чтения, обрыва, «Повторить», жеста и «Проверить».

const { unconfirmed, done, unread } = PAGE_NOTES;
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
    expect(words.settled(seen).note).toBe(unconfirmed);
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
    expect(next.settled({ at: 25 }).note).toBe(unconfirmed);
  });

  test('отказ и сомнение — вместе, сомнение последним', () => {
    expect(of(SILENT).settled(seen, DENIED, 20).note).toBe(
      `Нет доступа. ${unconfirmed}`,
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
  test('прочитано: «Экран обновлён», вопрос цел до следующего жеста', () => {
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

describe('PageWords — слова называют дело', () => {
  const MILK = 'Выполнить — Купить молоко';
  const MOM = 'Выполнить — Позвонить маме';
  const cut = (key: string, deed: string): PageSaid => ({
    note: unconfirmed,
    next: unconfirmed,
    lost: unconfirmed,
    offline: PAGE_NOTES.interruptedAct,
    doubt: { key, check: unconfirmed },
    deed,
  });
  const MILK_CUT = cut('первое', MILK);
  const pressed = { at: 15, key: 'второе', deed: MOM };

  test('имя в кавычках, точка, текст; слово без имени — как есть', () => {
    expect(of({ ...DONE, deed: MILK }).note).toBe(`«${MILK}». ${done}`);
    expect(of(DONE).note).toBe(done);
    expect(of(MILK_CUT).broken(20).note).toBe(
      `«${MILK}». ${PAGE_NOTES.interruptedAct}`,
    );
  });

  test('два сомнения с разными именами видны оба, одним текстом', () => {
    const both = of(MILK_CUT).settled(pressed, cut('второе', MOM), 20);
    expect(both.note).toBe(`«${MILK}», «${MOM}». ${unconfirmed}`);
  });

  test('другое действие имя прежнего сомнения не трогает', () => {
    expect(of(MILK_CUT).settled(pressed).note).toBe(
      `«${MILK}». ${unconfirmed}`,
    );
  });

  test('«эта не записана, а прошлая могла» чужое сомнение не прячет', () => {
    const words = of(MILK_CUT).settled(
      pressed,
      { ...taken('второе'), deed: MOM },
      20,
    );
    expect(words.note).toBe(
      `«${MILK}». ${unconfirmed} «${MOM}». ${superseded}`,
    );
  });

  test('«могла записаться» о том же деле прячет прежнее, о чужом — нет', () => {
    const mine = of(MILK_CUT).say({
      ...silent('второе'),
      deed: MILK,
      at: 20,
    });
    expect(mine.note).toBe(`«${MILK}». ${SILENT.note}`);
    const other = of(MILK_CUT).say({ ...silent('второе'), deed: MOM, at: 20 });
    expect(other.note).toBe(
      `«${MILK}». ${unconfirmed} «${MOM}». ${SILENT.note}`,
    );
  });

  test('«Проверить» не удалось: у чужого дела свои слова', () => {
    const both = of(MILK_CUT).say({
      ...taken('второе'),
      deed: MOM,
      at: 12,
    });
    const why = `${PAGE_NOTES.unchecked}: Сервис молчит.`;
    expect(both.unchecked(15, 20, 'Сервис молчит').note).toBe(
      `«${MILK}». ${why} ${unconfirmed} «${MOM}». ${why} ${superseded}`,
    );
  });

  test('«Проверить» прочитало экран: одно «обновлён» на оба дела', () => {
    const both = of(MILK_CUT).settled(pressed, cut('второе', MOM), 20);
    expect(both.checked(25, 30).note).toBe(
      `«${MILK}», «${MOM}». ${PAGE_NOTES.checked}`,
    );
  });

  test('не исполненное из очереди называет дело нажатия', () => {
    const skipped: PageSaid = { ...PASSING, skipped: true };
    const words = of({ ...UNREAD, deed: MILK }).settled(
      { at: 5, key: 'второе', deed: MOM },
      skipped,
      20,
    );
    expect(words.note).toBe(
      `«${MILK}». ${unread}. «${MOM}». ${PAGE_NOTES.skipped}`,
    );
  });
});

describe('PageWords — более раннее нажатие того же дела', () => {
  const EARLIER =
    'Более раннее нажатие: записалось ли, неизвестно. Проверь, прежде чем повторить.';
  const DEED = 'Создать задачу';
  const first = { ...silent('яйца'), deed: DEED };
  const next = { at: 15, key: 'сыр', deed: DEED };
  const later = (said?: PageSaid, gesture: PageGesture = next) =>
    of(first).settled(gesture, said, 20);

  test.each([
    ['удача без слов', undefined, undefined],
    ['удача с заметкой', lasting('Задача создана'), 'Задача создана'],
    ['отказ', DENIED, 'Нет доступа'],
    ['замечания полей', { issues: [] }, undefined],
    ['конфликт', { ...CONFLICT, deed: DEED }, undefined],
    ['не ушло', { ...PASSING, skipped: true }, PAGE_NOTES.unavailable],
  ] as const)('%s: о первой — «более раннее»', (_, said, before) => {
    const words = later(
      said,
      said === undefined ? { ...next, done: true } : next,
    );
    expect(words.note).toBe(
      [before && `${before}.`, `«${DEED}». ${EARLIER}`]
        .filter(Boolean)
        .join(' '),
    );
  });

  test('имена разные — прежние слова', () => {
    const words = later(DENIED, { ...next, deed: 'Другое' });
    expect(words.note).toBe(`Нет доступа. «${DEED}». ${unconfirmed}`);
  });

  test('исход последнего неизвестен — прежние слова, один раз', () => {
    const words = later({ ...silent('сыр'), deed: DEED });
    expect(words.note).toBe(`«${DEED}». ${unconfirmed}`);
    // И после «более раннего»: новое нажатие без ответа.
    const after = later(DENIED).settled(
      { at: 25, key: 'хлеб', deed: DEED },
      { ...CUT, deed: DEED },
      30,
    );
    expect(after.note).toBe(`«${DEED}». ${unconfirmed}`);
  });

  test('вопрос подтверждения — исход ещё не известен', () => {
    const confirm = {
      confirm: {
        action: 'create',
        label: 'Создать',
        description: '?',
        input: {},
        revision: 1,
      },
    };
    expect(later(confirm).note).toBe(`«${DEED}». ${unconfirmed}`);
  });

  test('без связи, после чтения и непрочитанным — то же слово', () => {
    const words = of({ ...CUT, deed: DEED }).settled(next, DENIED, 20);
    const said = `Нет доступа. «${DEED}». ${EARLIER}`;
    expect(words.broken(30).note).toBe(said);
    expect(words.broken(30).read(40).note).toBe(said);
    expect(words.unread(40).note).toBe(said);
    expect(words.unchecked(30, 40).note).toContain(EARLIER);
  });

  test('другое действие после — «более раннее» остаётся', () => {
    const words = later(DENIED).settled(
      { at: 25, key: 'выполнить', deed: 'Выполнить' },
      undefined,
      30,
    );
    expect(words.note).toBe(`«${DEED}». ${EARLIER}`);
  });

  test('сомнение без причины: то же дело с причиной его прячет', () => {
    const words = of(first)
      .say({ ...taken('второе'), deed: DEED, at: 18 })
      .settled(next, DENIED, 20);
    expect(words.note).toBe(`Нет доступа. «${DEED}». ${superseded}`);
  });

  test('«Проверить» меняет на «обновлён»', () => {
    expect(later().checked(30, 40).note).toBe(
      `«${DEED}». ${PAGE_NOTES.checked}`,
    );
  });
});

describe('PageWords — перенос с ушедшего экрана', () => {
  const at = (said: PageSaid, deed: string, time = 10) =>
    PageWords.of({ ...said, deed }, time);

  test('join: слова другого списка следом, время прежнее', () => {
    const joined = of(DENIED).join(PageWords.of(SILENT, 20));

    expect(joined.note).toBe(`Нет доступа. ${SILENT.note}`);
    // Жест между двумя временами снимает только сказанное раньше него.
    expect(joined.settled({ at: 15 }).note).not.toContain('Нет доступа');
    expect(joined.settled({ at: 5 }).note).toContain('Нет доступа');
    expect(PageWords.NONE.join(PageWords.NONE).empty).toBe(true);
  });

  test('unproven: только сомнения без ответа «Проверить»', () => {
    const words = of(DENIED).join(of(SILENT));

    expect(words.unproven.note).toBe(SILENT.note);
    expect(words.checked(20, 21).unproven.empty).toBe(true);
    expect(words.unchecked(20, 21).unproven.empty).toBe(false);
  });

  test('byDeed: по имени дела, без имени впереди', () => {
    const words = at(DENIED, 'Выполнить — Хлеб').join(
      at(SILENT, 'Выполнить — Молоко'),
    );

    expect([...words.byDeed]).toEqual([
      ['Выполнить — Хлеб', 'Нет доступа'],
      ['Выполнить — Молоко', `${SILENT.note}`],
    ]);
  });

  test('without: снятые дела уходят', () => {
    const words = at(DENIED, 'Первое').join(at(SILENT, 'Второе'));

    expect([...words.without(new Set(['Первое'])).byDeed.keys()]).toEqual([
      'Второе',
    ]);
  });
});
