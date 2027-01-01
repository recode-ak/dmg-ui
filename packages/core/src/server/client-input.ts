import * as v from 'valibot';

// Схемы недоверенного вызова UC: предел длины строк — от клиента сессии;
// внутренний путь уведомителя проходит их же, его значения в пределе.

/** Предел длины строк клиента: модуль, UC и идентификатор причины. */
const MAX_LENGTH = 256;

/** Строка-идентификатор клиента: непустая, не длиннее предела. */
export const ClientId = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(MAX_LENGTH),
);

/** Идентификатор, который пишется в лог как есть: uuid, ulid, `префикс:123`. */
const LOGGABLE_ID = /^[A-Za-z0-9_:-]{1,64}$/;

/**
 * Идентификатор для записи лога: прочий набор символов и длина — это строка
 * постороннего (адрес сайта, перевод строки), вместо неё — фиксированное
 * слово. След и ответ не меняются.
 */
export const loggableId = (id: string): string =>
  LOGGABLE_ID.test(id) ? id : 'не по образцу';

/**
 * Причина вызова от клиента: ровно одно из `requestId` и `eventId`. Ни
 * одного или оба — не по схеме; прочие поля вызова (`trace`, `channel`,
 * `correlationId`) схема не берёт — след собирает сервер.
 */
export const ClaimedCause = v.union([
  v.object({ requestId: ClientId, eventId: v.optional(v.never()) }),
  v.object({ eventId: ClientId, requestId: v.optional(v.never()) }),
]);
