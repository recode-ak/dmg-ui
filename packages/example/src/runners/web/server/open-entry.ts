import { ownPlace } from '../../web-app/sign-in/own-place';
import type { PersonPasses } from '../../web-app/sign-in/person-passes';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { WEB_COOKIE } from '../common/web.const';
import type { GuestPasses } from './guest-passes';
import { GUEST_TTL_S } from './guest-passes.const';
import type { PeopleTokens } from './people-tokens';
import { COOKIE_ATTRIBUTES } from './web-server.const';

/** Пропуска вошедших — у приложения с настоящим входом. */
export type SignedPasses = {
  readonly passes: PersonPasses;
  readonly passCookie: (pass: string, maxAge: number) => string;
};

/**
 * Вход раннера, открытого без входа (D-UI-237): кто пришёл (`/_me`), пропуск
 * гостя (`/_guest`), смена прав (`/_rights`), выход и место, куда вернуть после входа и выхода.
 * Источник каждого `POST` сервер проверяет до вызова.
 */
export class OpenEntry {
  constructor(
    private readonly tokens: PeopleTokens,
    private readonly passes: GuestPasses,
    private readonly origins: () => readonly string[],
    private readonly switchAdmin: (uuid: string) => Promise<void>,
    private readonly signed?: SignedPasses,
  ) {}

  /** `uuid` по пропуску: вошедшего, человека, иначе гостя. */
  async uuidOf(token: string): Promise<string | undefined> {
    return (await this.personOf(token)) ?? this.passes.uuidOf(token);
  }

  private async personOf(token: string): Promise<string | undefined> {
    return (
      this.signed?.passes.person(token) ?? (await this.tokens.personOf(token))
    );
  }

  /** Кто за cookie; cookie не ставит: запрос с чужого сайта её не несёт. */
  me(token: string | undefined): Response {
    const key = token === undefined ? undefined : this.tokens.keyOf(token);
    const person =
      (token === undefined ? undefined : this.signed?.passes.person(token)) ??
      EXAMPLE_PEOPLE.find((candidate) => candidate.key === key)?.uuid;
    const guest = token === undefined ? undefined : this.passes.uuidOf(token);
    const who =
      person !== undefined
        ? { who: 'user', uuid: person }
        : guest !== undefined
          ? { who: 'guest', uuid: guest }
          : { who: 'none' };
    return Response.json(who, { headers: { 'Cache-Control': 'no-store' } });
  }

  /**
   * Пропуск гостя тому, у кого нет годного: ни гостевого, ни человека.
   * Вошедшему — тот же пропуск на новый срок.
   */
  async guest(token: string | undefined): Promise<Response> {
    const { signed } = this;
    if (token !== undefined && signed?.passes.person(token) !== undefined) {
      signed.passes.renew(token);
      return new Response(null, {
        status: 204,
        headers: {
          'Cache-Control': 'no-store',
          'Set-Cookie': signed.passCookie(token, signed.passes.ttlS),
        },
      });
    }
    const known =
      token !== undefined && (await this.uuidOf(token)) !== undefined;
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        ...(known
          ? {}
          : {
              'Set-Cookie': `${WEB_COOKIE}=${this.passes.issue()}; ${COOKIE_ATTRIBUTES}; Max-Age=${GUEST_TTL_S}`,
            }),
      },
    });
  }

  /**
   * Учебная дыра: человек меняет право администратора сам себе, открытые
   * вкладки узнают о нём по каналу. В продукте так нельзя — права меняет тот,
   * кому это разрешает домен. Гостю и без пропуска — `403`; тело не читается.
   */
  async rights(token: string | undefined): Promise<Response> {
    const uuid = token === undefined ? undefined : await this.personOf(token);
    if (uuid === undefined) return new Response(null, { status: 403 });
    await this.switchAdmin(uuid);
    return new Response(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  leave(request: Request): Response {
    return this.back(
      request,
      `${WEB_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0`,
    );
  }

  /**
   * `303` на место, откуда пришли, с новой cookie. Корень — того источника,
   * откуда пришёл `POST`: он уже проверен, и cookie там.
   */
  back(request: Request, cookie: string): Response {
    const from = request.headers.get('origin') ?? '';
    return new Response(null, {
      status: 303,
      headers: {
        Location: ownPlace(request.headers.get('referer'), [
          from,
          ...this.origins(),
        ]),
        'Set-Cookie': cookie,
        'Cache-Control': 'no-store',
      },
    });
  }
}
