import type { PageClock } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import { WEB_PATHS } from '../../web/common/web.const';

/** Сколько ждать ответ, прежде чем считать, что до сервера не дошло. */
export const WHO_TIMEOUT_MS = 5000;

const Answer = v.object({
  who: v.picklist(['none', 'guest', 'user']),
  uuid: v.optional(v.string()),
  release: v.string(),
});

export type WhoAmI =
  | ({ readonly kind: 'answer' } & v.InferOutput<typeof Answer>)
  /** Не дошло или нет ответа в срок: сервер может быть выключен. */
  | { readonly kind: 'unreachable' }
  /** Дошло не то: 5xx, не JSON, не по схеме. */
  | { readonly kind: 'broken' };

export type WhoAmISpec = {
  fetch(url: string): Promise<Response>;
  readonly clock: PageClock;
};

/** Кто пришёл (`GET /_me`); не отклоняется. */
export const whoAmI = async (spec: WhoAmISpec): Promise<WhoAmI> => {
  const late = Promise.withResolvers<WhoAmI>();
  const cancel = spec.clock.after(WHO_TIMEOUT_MS, () =>
    late.resolve({ kind: 'unreachable' }),
  );
  try {
    return await Promise.race([asked(spec), late.promise]);
  } finally {
    cancel();
  }
};

const asked = async (spec: WhoAmISpec): Promise<WhoAmI> => {
  let response: Response;
  try {
    response = await spec.fetch(WEB_PATHS.me);
  } catch {
    return { kind: 'unreachable' };
  }
  if (!response.ok) return { kind: 'broken' };
  try {
    const answer = v.parse(Answer, await response.json());
    return { kind: 'answer', ...answer };
  } catch {
    return { kind: 'broken' };
  }
};

export type GuestPassSpec = {
  fetch(url: string, init: RequestInit): Promise<Response>;
  readonly clock: PageClock;
};

/**
 * Пропуск гостя (`POST /_guest`) со сроком, как у `/_me`: зависший запрос
 * оставил бы пустую страницу. Не выдан или нет ответа в срок — отказ.
 */
export const takeGuestPass = async (spec: GuestPassSpec): Promise<void> => {
  const late = Promise.withResolvers<undefined>();
  const cancel = spec.clock.after(WHO_TIMEOUT_MS, () =>
    late.resolve(undefined),
  );
  try {
    const issued = await Promise.race([
      spec.fetch(WEB_PATHS.guest, { method: 'POST' }),
      late.promise,
    ]);
    if (!issued?.ok) throw new Error('пропуск гостя не выдан');
  } finally {
    cancel();
  }
};
