import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { WEB_COOKIE } from '../common/web.const';
import type { GuestPasses } from './guest-passes';
import { GUEST_TTL_S } from './guest-passes.const';
import type { PeopleTokens } from './people-tokens';
import { COOKIE_ATTRIBUTES } from './web-server.const';
import type { WebAssets } from './web-server.types';

/**
 * Вход раннера, открытого без входа (D-UI-237): кто пришёл (`/_me`), пропуск
 * гостя (`/_guest`), смена прав (`/_rights`), выход и место, куда вернуть после входа и выхода.
 * Источник каждого `POST` сервер проверяет до вызова.
 */
export class OpenEntry {
  /** Отпечаток сборки клиента: по нему вкладка узнаёт, что сервер обновился. */
  private readonly release: string;

  constructor(
    private readonly tokens: PeopleTokens,
    private readonly passes: GuestPasses,
    assets: WebAssets,
    private readonly origins: () => readonly string[],
    private readonly switchAdmin: (uuid: string) => Promise<void>,
  ) {
    const hash = new Bun.CryptoHasher('sha256');
    hash.update(assets.code);
    hash.update(assets.styles);
    for (const { path, code } of assets.chunks ?? []) {
      hash.update(path);
      hash.update(code);
    }
    this.release = hash.digest('hex').slice(0, 16);
  }

  /** `uuid` по пропуску: человека, иначе гостя. */
  async uuidOf(token: string): Promise<string | undefined> {
    return (await this.tokens.personOf(token)) ?? this.passes.uuidOf(token);
  }

  /** Кто за cookie; cookie не ставит: запрос с чужого сайта её не несёт. */
  me(token: string | undefined): Response {
    const key = token === undefined ? undefined : this.tokens.keyOf(token);
    const person = EXAMPLE_PEOPLE.find((candidate) => candidate.key === key);
    const guest = token === undefined ? undefined : this.passes.uuidOf(token);
    const who =
      person !== undefined
        ? { who: 'user', uuid: person.uuid }
        : guest !== undefined
          ? { who: 'guest', uuid: guest }
          : { who: 'none' };
    return Response.json(
      { ...who, release: this.release },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  /** Пропуск гостя тому, у кого нет годного: ни гостевого, ни человека. */
  async guest(token: string | undefined): Promise<Response> {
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
    const uuid =
      token === undefined ? undefined : await this.tokens.personOf(token);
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

  /** `303` на место, откуда пришли, с новой cookie. */
  back(request: Request, cookie: string): Response {
    return new Response(null, {
      status: 303,
      headers: {
        Location: this.place(request.headers.get('referer')),
        'Set-Cookie': cookie,
        'Cache-Control': 'no-store',
      },
    });
  }

  /**
   * Адрес страницы из `Referer` своего источника — всегда полный: путь
   * `//чужой.сайт` сам по себе увёл бы на чужой сайт. Иначе и для служебных
   * `/_…` — корень.
   */
  private place(referer: string | null): string {
    if (referer === null || !URL.canParse(referer)) return '/';
    const url = new URL(referer);
    if (!this.origins().includes(url.origin)) return '/';
    if (url.pathname.startsWith('/_')) return '/';
    url.username = '';
    url.password = '';
    return url.href;
  }
}
