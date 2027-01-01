import { Database } from 'bun:sqlite';
import { closeSync, fchmodSync, openSync } from 'node:fs';

/** Сколько живёт пропуск вошедшего после последнего продления — 90 дней. */
export const PERSON_PASS_TTL_S = 90 * 24 * 60 * 60;

/**
 * Столько ждать чужой замок файла: его держит чтение или копирование. SQLite
 * синхронный — на это время стоит весь процесс. Дольше — бросок, запрос отвечает
 * ошибкой.
 */
const BUSY_TIMEOUT_MS = 100;

/** На старте дольше: сервер ещё не отвечает, а бросок не дал бы ему подняться. */
const START_TIMEOUT_MS = 1000;

/** Чаще раза в сутки запись не продлевается. */
const RENEW_STEP_MS = 24 * 60 * 60 * 1000;

/** Отпечаток пропуска: только он и лежит в файле. */
export const hashOf = (pass: string): string =>
  new Bun.CryptoHasher('sha256').update(pass).digest('base64url');

/**
 * Пропуска вошедших: в файле `0600` лежат SHA-256 пропуска, `uuid` и срок —
 * самого пропуска нет нигде. Перезапуск никого не выкидывает; удалённый
 * пропуск не оживает. Сбой файла — бросок: вызывающий отказывает.
 * @see ./person-passes.test.ts
 */
export class PersonPasses {
  private revoked = 0;

  private constructor(
    private readonly db: Database,
    private readonly now: () => number,
    /** Срок пропуска, секунды: им же срок cookie. */
    readonly ttlS: number,
  ) {}

  static open(
    file: string,
    now: () => number = Date.now,
    ttlS: number = PERSON_PASS_TTL_S,
  ): PersonPasses {
    // Права — до первой записи: пустой файл заводим сами, лежавший закрываем.
    const descriptor = openSync(file, 'a', 0o600);
    try {
      fchmodSync(descriptor, 0o600);
    } finally {
      closeSync(descriptor);
    }
    const db = new Database(file);
    db.run(`PRAGMA busy_timeout = ${START_TIMEOUT_MS}`);
    db.run(
      'CREATE TABLE IF NOT EXISTS pass (hash TEXT PRIMARY KEY, uuid TEXT NOT NULL, expires INTEGER NOT NULL) STRICT',
    );
    const passes = new PersonPasses(db, now, ttlS);
    passes.sweep();
    db.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    return passes;
  }

  /** Просроченные строки: у долго живущего сервера иначе копятся. */
  private sweep(): void {
    this.db.run('DELETE FROM pass WHERE expires <= ?', [this.now()]);
  }

  /** Новый пропуск человека: 32 случайных байта. Наружу — только сейчас. */
  issue(uuid: string): string {
    const pass = Buffer.from(
      crypto.getRandomValues(new Uint8Array(32)),
    ).toString('base64url');
    this.sweep();
    this.db.run('INSERT INTO pass (hash, uuid, expires) VALUES (?, ?, ?)', [
      hashOf(pass),
      uuid,
      this.now() + this.ttlS * 1000,
    ]);
    return pass;
  }

  /** `uuid` по пропуску; чужой, просроченный, удалённый — `undefined`. */
  person(pass: string): string | undefined {
    const found = this.db
      .query<{ uuid: string }, [string, number]>(
        'SELECT uuid FROM pass WHERE hash = ? AND expires > ?',
      )
      .get(hashOf(pass), this.now());
    return found?.uuid;
  }

  /** Продлить живой пропуск на полный срок; записано ли. */
  renew(pass: string): boolean {
    const now = this.now();
    const expires = now + this.ttlS * 1000;
    const { changes } = this.db.run(
      'UPDATE pass SET expires = ? WHERE hash = ? AND expires > ? AND expires <= ?',
      [expires, hashOf(pass), now, expires - RENEW_STEP_MS],
    );
    return changes > 0;
  }

  remove(pass: string): void {
    this.removeHash(hashOf(pass));
  }

  /** То же по отпечатку; была ли строка. */
  removeHash(hash: string): boolean {
    const { changes } = this.db.run('DELETE FROM pass WHERE hash = ?', [hash]);
    return changes > 0;
  }

  /**
   * Растёт с каждым `forgetPerson`: по нему вход узнаёт об отзыве, пришедшем,
   * пока приложение узнавало человека. Счётчик общий, а не по человеку: кто
   * входит, до ответа неизвестно, и лишний `busy` при чужом отзыве терпим.
   * Отзыв из другого процесса счётчик не видит.
   */
  get revocations(): number {
    return this.revoked;
  }

  /** Все пропуска человека; открытые соединения закрывает `recheck()`. */
  forgetPerson(uuid: string): void {
    this.revoked += 1;
    this.db.run('DELETE FROM pass WHERE uuid = ?', [uuid]);
  }

  close(): void {
    this.db.close();
  }
}
