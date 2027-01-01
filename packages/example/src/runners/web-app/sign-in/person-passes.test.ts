import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { PERSON_PASS_TTL_S, PersonPasses } from './person-passes';

const tmp = useTempDir('person-passes-');
const opened: PersonPasses[] = [];
const DAY = 24 * 60 * 60 * 1000;
const TTL = PERSON_PASS_TTL_S * 1000;

afterEach(() => {
  for (const passes of opened.splice(0)) passes.close();
});

/** Часы в руках теста и файл в его каталоге. */
const open = (now = { ms: 1_000_000 }) => {
  const file = join(tmp().path, 'passes.db');
  const passes = PersonPasses.open(file, () => now.ms);
  opened.push(passes);
  return { passes, now, file };
};

/** Всё, что лежит на диске, одной строкой. */
const stored = (file: string) =>
  Bun.file(file)
    .arrayBuffer()
    .then((bytes) => Buffer.from(bytes).toString('latin1'));

describe('PersonPasses — пропуск', () => {
  it('выданный узнаётся; 32 случайных байта, каждый раз новый', () => {
    const { passes } = open();

    const first = passes.issue('anna');
    const second = passes.issue('anna');

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    expect(passes.person(first)).toBe('anna');
    expect(passes.person(second)).toBe('anna');
  });

  it('чужой, пустой и просроченный — undefined', () => {
    const { passes, now } = open();
    const pass = passes.issue('anna');

    expect(passes.person('чужой')).toBeUndefined();
    expect(passes.person('')).toBeUndefined();
    now.ms += TTL - 1000;
    expect(passes.person(pass)).toBe('anna');
    now.ms += 1000;
    expect(passes.person(pass)).toBeUndefined();
  });

  it('удалённый — undefined, прочие живы', () => {
    const { passes } = open();
    const gone = passes.issue('anna');
    const kept = passes.issue('anna');

    passes.remove(gone);

    expect(passes.person(gone)).toBeUndefined();
    expect(passes.person(kept)).toBe('anna');
  });

  it('forgetPerson — все пропуска человека, чужие живы', () => {
    const { passes } = open();
    const phone = passes.issue('anna');
    const laptop = passes.issue('anna');
    const other = passes.issue('boris');

    passes.forgetPerson('anna');

    expect(passes.person(phone)).toBeUndefined();
    expect(passes.person(laptop)).toBeUndefined();
    expect(passes.person(other)).toBe('boris');
  });

  it('новый экземпляр на том же файле узнаёт прежний пропуск', () => {
    const first = open();
    const pass = first.passes.issue('anna');
    first.passes.close();

    const again = open(first.now);

    expect(again.passes.person(pass)).toBe('anna');
  });

  it('в файле самого пропуска нет — только хеш', async () => {
    const { passes, file } = open();
    const pass = passes.issue('anna-uuid');
    passes.close();

    const text = await stored(file);

    expect(text).toContain('anna-uuid');
    expect(text).not.toContain(pass);
    expect(text).not.toContain(
      Buffer.from(pass, 'base64url').toString('latin1'),
    );
    expect(text).toContain(
      new Bun.CryptoHasher('sha256').update(pass).digest('base64url'),
    );
  });

  it('файл — 0600, и уже лежавший открытым закрывается', () => {
    const { file } = open();
    expect(statSync(file).mode & 0o777).toBe(0o600);

    const loose = join(tmp().path, 'loose.db');
    writeFileSync(loose, '', { mode: 0o644 });
    opened.push(PersonPasses.open(loose));

    expect(statSync(loose).mode & 0o777).toBe(0o600);
  });

  it('просроченные из файла убираются при открытии', () => {
    const first = open();
    first.passes.issue('anna');
    first.now.ms += TTL;
    first.passes.close();

    open(first.now).passes.close();

    const db = new Database(first.file, { readonly: true });
    expect(db.query('SELECT count(*) AS n FROM pass').get()).toEqual({ n: 0 });
    db.close();
  });
});

describe('PersonPasses — уборка при выдаче', () => {
  it('issue удаляет просроченные строки, живые остаются', () => {
    const { passes, now, file } = open();
    passes.issue('anna');
    now.ms += DAY;
    const living = passes.issue('boris');
    now.ms += TTL - DAY;

    passes.issue('clara');

    const db = new Database(file, { readonly: true });
    expect(db.query('SELECT uuid FROM pass ORDER BY uuid').all()).toEqual([
      { uuid: 'boris' },
      { uuid: 'clara' },
    ]);
    db.close();
    expect(passes.person(living)).toBe('boris');
  });
});

describe('PersonPasses — продление', () => {
  it('дважды за сутки — одна запись', () => {
    const { passes, now } = open();
    const pass = passes.issue('anna');

    now.ms += DAY - 1000;
    expect(passes.renew(pass)).toBe(false);
    now.ms += 1000;
    expect(passes.renew(pass)).toBe(true);
    now.ms += DAY - 1000;
    expect(passes.renew(pass)).toBe(false);
  });

  it('продлённый живёт полный срок от продления', () => {
    const { passes, now } = open();
    const pass = passes.issue('anna');

    now.ms += 2 * DAY;
    passes.renew(pass);
    now.ms += TTL - 1000;
    expect(passes.person(pass)).toBe('anna');
    now.ms += 1000;
    expect(passes.person(pass)).toBeUndefined();
  });

  it('удалённый и просроченный продление не оживляет', () => {
    const { passes, now } = open();
    const removed = passes.issue('anna');
    const expired = passes.issue('boris');
    now.ms += 2 * DAY;
    passes.remove(removed);

    expect(passes.renew(removed)).toBe(false);
    now.ms += TTL;
    expect(passes.renew(expired)).toBe(false);
    expect(passes.person(removed)).toBeUndefined();
    expect(passes.person(expired)).toBeUndefined();
  });
});

/** Чужой процесс держит замок файла `ms`; ожидание у SQLite держит весь поток. */
const locked = async (file: string, ms: number) => {
  const holder = Bun.spawn(
    [
      process.execPath,
      '-e',
      `const { Database } = require('bun:sqlite');
       const db = new Database(${JSON.stringify(file)});
       db.run('BEGIN EXCLUSIVE');
       console.log('locked');
       await Bun.sleep(${ms});
       db.run('COMMIT');`,
    ],
    { stdin: 'ignore', stdout: 'pipe' },
  );
  await holder.stdout.getReader().read();
  return holder;
};

describe('PersonPasses — файл занят чужим чтением', () => {
  it('короткий чужой замок запись пережидает, а не бросает', async () => {
    const { passes, file } = open();
    const holder = await locked(file, 30);

    const pass = passes.issue('anna');

    expect(passes.person(pass)).toBe('anna');
    expect(await holder.exited).toBe(0);
  });

  it('на старте ждать можно дольше: процесс ещё никому не отвечает', async () => {
    const { passes, now, file } = open();
    const pass = passes.issue('anna');
    const holder = await locked(file, 300);

    const started = open(now);

    expect(started.file).toBe(file);
    expect(started.passes.person(pass)).toBe('anna');
    expect(await holder.exited).toBe(0);
  });

  it('долгий — бросок, а не ожидание: стоял бы весь процесс', async () => {
    const { passes, file } = open();
    const pass = passes.issue('anna');
    const holder = await locked(file, 600);

    // Не `undefined`: «не знаю» не выдаётся за «никто».
    expect(() => passes.person(pass)).toThrow('database is locked');
    holder.kill();
    await holder.exited;
  });
});
