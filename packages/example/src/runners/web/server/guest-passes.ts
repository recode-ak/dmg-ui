import { createHmac, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { GUEST_KEY_FILE, GUEST_PASS, GUEST_TTL_S } from './guest-passes.const';
import { TOKEN_BYTES, TOKEN_SHAPE } from './people-tokens.const';
import { readPrivate, writePrivate } from './private-file';

/**
 * Пропуска гостей (D-UI-237): `g.<uuid>.<срок>.<подпись>` — случайный номер,
 * конец срока в секундах эпохи и HMAC-SHA256 всего левее последней точки.
 * Сервер пропуска не хранит, только ключ в `guest.key` (права `0600`):
 * пропуск переживает перезапуск, пока жив ключ.
 */
export class GuestPasses {
  protected constructor(
    private readonly key: Buffer,
    private readonly now: () => number,
  ) {}

  /** Ключ из каталога `dir`; нет годного — новый, прежние пропуска негодны. */
  static async open(
    dir: string,
    uid?: number,
    now: () => number = Date.now,
  ): Promise<GuestPasses> {
    const file = join(dir, GUEST_KEY_FILE);
    let key = await readPrivate(file, uid);
    if (key === undefined || !TOKEN_SHAPE.test(key)) {
      key = Buffer.from(
        crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)),
      ).toString('base64url');
      await writePrivate(file, key);
    }
    return new GuestPasses(Buffer.from(key, 'base64url'), now);
  }

  issue(): string {
    const expiry = Math.floor(this.now() / 1000) + GUEST_TTL_S;
    const body = `g.${crypto.randomUUID()}.${expiry}`;
    return `${body}.${this.sign(body)}`;
  }

  /**
   * `uuid` гостя по пропуску; негодный — `undefined`. Номер человека примера
   * гостевым пропуском не бывает: права решаются по `uuid`.
   */
  uuidOf(pass: string): string | undefined {
    const [, body, uuid, expiry, signature] = GUEST_PASS.exec(pass) ?? [];
    if (body === undefined || signature === undefined) return undefined;
    const own = Buffer.from(this.sign(body));
    const given = Buffer.from(signature);
    if (own.length !== given.length || !timingSafeEqual(own, given)) {
      return undefined;
    }
    if (this.now() >= Number(expiry) * 1000) return undefined;
    return EXAMPLE_PEOPLE.some((person) => person.uuid === uuid)
      ? undefined
      : uuid;
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }
}
