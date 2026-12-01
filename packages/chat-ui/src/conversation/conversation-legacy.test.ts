import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import {
  LEGACY_REFS,
  type LegacySnapshotJson,
  legacyHeadSnapshot,
  legacyProdSnapshot,
  legacyReadable,
} from '../../testing/legacy-snapshot.fixture';
import { LegacySnapshot } from './conversation-legacy';
import { ConversationSnapshotSchema } from './conversation-snapshot';

// Читатель снимка беседы `version: 1` (D-UI-135, В-9, Р-20): снимок, который
// писал прод до мастера, читается как снимок версии 2. Черновик прежней
// версии не разбирается вовсе — любой вид, и формат прода, и черновик мастера
// до версии 2, — отбрасывается, а признак `interrupted` ставится только тогда,
// когда черновик был. Ссылки читаются поэлементно по схеме версии 2: не
// прошедшие (`skip` и прочие) отбрасываются, как и `confirm` с ключом `input`
// (в v0.11 там мог лежать открытый секрет), остальное — как есть. Часть не по
// схеме — снимок не по схеме. Синтетические снимки — `testing/legacy-snapshot.fixture`.

/** Снимок, каким его читает читатель: ссылки — по `legacyReadable`. */
const readable = (json: LegacySnapshotJson): LegacySnapshotJson => ({
  ...json,
  refs: legacyReadable(json.refs),
});

/** Снимок без ключа `draft`. */
const withoutDraft = (json: LegacySnapshotJson): LegacySnapshotJson => {
  const { draft, ...rest } = json;
  return rest;
};

/** Снимок без записи `skip`: у него остались только виды версии 2 (`confirm` с `input` ещё на месте). */
const withoutSkip = (json: LegacySnapshotJson): LegacySnapshotJson => ({
  ...json,
  refs: json.refs.filter((entry) => entry.kind !== 'skip'),
});

const valid = (value: unknown) =>
  v.safeParse(ConversationSnapshotSchema, value).success;

describe('LegacySnapshot — снимок прода с черновиком', () => {
  test('черновик отброшен, признак прерывания поставлен, остальное — как есть', () => {
    const raw = legacyProdSnapshot();

    const read = new LegacySnapshot().read(raw);

    expect<unknown>(read).toStrictEqual({
      ...withoutDraft(readable(raw)),
      version: 2,
      interrupted: true,
    });
  });

  test('записей `skip` и «Да» с входом в таблице нет, остальные десять видов — на месте и по порядку', () => {
    const raw = legacyProdSnapshot();

    const read = new LegacySnapshot().read(raw);

    expect(read?.refs.some((entry) => entry.ref === LEGACY_REFS.skip)).toBe(
      false,
    );
    expect(read?.refs.some((entry) => entry.ref === LEGACY_REFS.confirm)).toBe(
      false,
    );
    expect<unknown>(read?.refs).toStrictEqual(legacyReadable(raw.refs));
    expect(read?.refs).toHaveLength(raw.refs.length - 2);
  });

  test('результат проходит схему версии 2 (признак схема не пишет)', () => {
    const read = new LegacySnapshot().read(legacyProdSnapshot());

    expect(valid(read)).toBe(true);
    expect(read).toBeDefined();
    const parsed = v.parse(ConversationSnapshotSchema, read);
    expect(parsed.version).toBe(2);
    expect('interrupted' in parsed).toBe(false);
  });

  test('читатель не правит чужой объект', () => {
    const raw = legacyProdSnapshot();

    new LegacySnapshot().read(raw);

    expect(raw).toStrictEqual(legacyProdSnapshot());
  });

  test('снимок без записи `skip`, только с прежним черновиком: прерывание всё равно есть (отказ не зависит от `skip`)', () => {
    const raw = withoutSkip(legacyProdSnapshot());

    const read = new LegacySnapshot().read(raw);

    expect(read?.interrupted).toBe(true);
    expect(read?.refs).toHaveLength(legacyReadable(raw.refs).length);
    expect(read !== undefined && 'draft' in read).toBe(false);
  });
});

describe('LegacySnapshot — черновик не разбирается', () => {
  test('черновик формата версии 1 до этого среза (форма, которую ядро не примет): отброшен, признак есть', () => {
    const read = new LegacySnapshot().read(legacyHeadSnapshot());

    expect(read?.version).toBe(2);
    expect(read?.interrupted).toBe(true);
    expect(read !== undefined && 'draft' in read).toBe(false);
    expect(valid(read)).toBe(true);
  });

  test.each([
    ['строка', 'мусор'],
    ['число', 42],
    ['пустой объект', {}],
    ['массив', [1, 2]],
    ['объект с лишним', { serial: -5, fields: 'нет', чужое: true }],
  ])('draft — %s: отброшен без разбора, признак есть', (_, draft) => {
    const raw = { ...legacyHeadSnapshot(), draft };

    const read = new LegacySnapshot().read(raw);

    expect(read).toBeDefined();
    expect(read?.interrupted).toBe(true);
    expect(read !== undefined && 'draft' in read).toBe(false);
  });
});

describe('LegacySnapshot — признак прерывания только за потерянный черновик', () => {
  test('черновика не было, а `skip`-ссылка отброшена: признака нет (человек стоял на виде экрана)', () => {
    const raw = withoutDraft(legacyProdSnapshot());

    const read = new LegacySnapshot().read(raw);

    expect(read?.refs.some((entry) => entry.ref === LEGACY_REFS.skip)).toBe(
      false,
    );
    expect(read?.interrupted).toBeUndefined();
    expect(read !== undefined && 'interrupted' in read).toBe(false);
  });

  test('ни черновика, ни `skip`, ни «Да» с входом: снимок версии 2 без признака, остальное то же', () => {
    const raw = readable(withoutDraft(legacyProdSnapshot()));

    const read = new LegacySnapshot().read(raw);

    expect<unknown>(read).toStrictEqual({ ...raw, version: 2 });
  });

  test('ключ `interrupted` во входящем снимке версии 1 признаком не считается', () => {
    const raw = { ...withoutDraft(withoutSkip(legacyProdSnapshot())) };

    const read = new LegacySnapshot().read({ ...raw, interrupted: true });

    expect(read).toBeDefined();
    expect(read !== undefined && 'interrupted' in read).toBe(false);
  });
});

describe('LegacySnapshot — ссылки поэлементно', () => {
  test('не прошедшие схему версии 2 отброшены, прошедшие остались', () => {
    const raw = withoutDraft(legacyProdSnapshot());
    const good = legacyReadable(raw.refs);
    const bad: unknown[] = [
      { ref: 'abcdf1', kind: 'jump', label: 'Прыжок' },
      { ref: 'R1', kind: 'home', label: 'Заглавная ссылка' },
      { ref: 'abcdf2', kind: 'back', label: 'Без номера экрана' },
      { ref: 'abcdf3', kind: 'home', label: 'л'.repeat(1025) },
      'мусор',
      null,
      42,
    ];

    const read = new LegacySnapshot().read({
      ...raw,
      refs: [...raw.refs, ...bad],
    });

    expect<unknown>(read?.refs).toStrictEqual(good);
  });

  test.each([
    ['объект', { id: 'req-1' }],
    ['секрет строкой', 'pin-secret-77'],
    ['null', null],
    ['пустой объект', {}],
  ])(
    '«Да» с ключом `input` (%s) отброшена, соседние ссылки целы',
    (_, input) => {
      const raw = withoutDraft(legacyProdSnapshot());
      const confirm = {
        ref: 'abcdf9',
        kind: 'confirm',
        screen: 1,
        revision: 3,
        action: 'edit',
        yes: true,
        input,
        label: 'Да',
      };

      const read = new LegacySnapshot().read({
        ...raw,
        refs: [...raw.refs, confirm],
      });

      expect(read?.refs.some((entry) => entry.ref === 'abcdf9')).toBe(false);
      expect<unknown>(read?.refs).toStrictEqual(legacyReadable(raw.refs));
      expect(JSON.stringify(read)).not.toContain('pin-secret-77');
    },
  );

  test('«Да» и «Нет» без ключа `input` (в том числе мастера, с номером черновика) остаются записями (характеризация)', () => {
    const raw = withoutDraft(legacyProdSnapshot());
    const kept = [
      {
        ref: 'abcdf8',
        kind: 'confirm',
        screen: 1,
        revision: 3,
        action: 'remind',
        yes: true,
        draft: 2,
        label: 'Да',
      },
      {
        ref: 'abcdf9',
        kind: 'confirm',
        screen: 1,
        revision: 3,
        action: 'refresh',
        yes: false,
        label: 'Нет',
      },
    ];

    const read = new LegacySnapshot().read({
      ...raw,
      refs: [...raw.refs, ...kept],
    });

    expect<unknown>(
      read?.refs.filter((entry) => kept.some((item) => item.ref === entry.ref)),
    ).toStrictEqual(kept);
  });

  test('все ссылки не прошли: таблица пуста, снимок читается', () => {
    const raw = withoutDraft(legacyProdSnapshot());

    const read = new LegacySnapshot().read({
      ...raw,
      refs: [{ ref: 'abcdf1', kind: 'skip', draft: 1, field: 'a', label: 'П' }],
    });

    expect(read?.refs).toEqual([]);
    expect(read?.serial).toBe(raw.serial);
  });

  test('ссылки шагов мастера версии 2 (`choice`, `wizard`, `page of field`) остаются записями', () => {
    const raw = legacyHeadSnapshot();

    const read = new LegacySnapshot().read(raw);

    expect<unknown>(read?.refs).toStrictEqual(raw.refs);
  });
});

describe('LegacySnapshot — часть не по схеме: снимок не по схеме', () => {
  const base = withoutDraft(withoutSkip(legacyProdSnapshot()));

  test('база теста читается', () => {
    expect(new LegacySnapshot().read(base)).toBeDefined();
  });

  test.each([
    ['личности нет', { person: undefined }],
    ['личность — число', { person: 7 }],
    ['личность длиннее 64', { person: 'p'.repeat(65) }],
    ['номер отрицательный', { serial: -1 }],
    ['номер дробный', { serial: 1.5 }],
    ['ссылок не массив', { refs: 'мусор' }],
    ['ссылок нет', { refs: undefined }],
    ['seen не массив', { seen: 'u1' }],
    ['seen — 129 id', { seen: Array.from({ length: 129 }, (_, i) => `u${i}`) }],
    ['id в seen длиннее 256', { seen: ['x'.repeat(257)] }],
    ['notified — не строки', { notified: [1] }],
    ['notified — ключ длиннее 64', { notified: ['x'.repeat(65)] }],
    [
      'экран: отпечаток длиннее 64',
      { screen: { ...base.screen, shown: 'a'.repeat(65) } },
    ],
    [
      'экран: 33 сообщения',
      {
        screen: {
          ...base.screen,
          handles: Array.from({ length: 33 }, (_, i) => `h${i}`),
        },
      },
    ],
    [
      'экран: положение не boolean',
      { screen: { ...base.screen, latest: 'да' } },
    ],
    ['экран: не объект', { screen: 'мусор' }],
    ['путь из 17 элементов', { path: Array.from({ length: 17 }, () => ({})) }],
    ['путь не массив', { path: { 0: {} } }],
  ])('%s', (_, patch) => {
    expect(new LegacySnapshot().read({ ...base, ...patch })).toBeUndefined();
  });
});

describe('LegacySnapshot — не его версия или мусор', () => {
  test.each([
    ['version: 2', { ...legacyHeadSnapshot(), version: 2 }],
    ['version: 3', { ...legacyHeadSnapshot(), version: 3 }],
    ['version: 0', { ...legacyHeadSnapshot(), version: 0 }],
    ['version — строка «1»', { ...legacyHeadSnapshot(), version: '1' }],
    ['version нет', { ...legacyHeadSnapshot(), version: undefined }],
    ['строка', 'снимок'],
    ['число', 42],
    ['null', null],
    ['undefined', undefined],
    ['массив', [legacyHeadSnapshot()]],
    ['пустой объект', {}],
  ])('%s — не по схеме, без броска', (_, raw) => {
    expect(() => new LegacySnapshot().read(raw)).not.toThrow();
    expect(new LegacySnapshot().read(raw)).toBeUndefined();
  });
});
