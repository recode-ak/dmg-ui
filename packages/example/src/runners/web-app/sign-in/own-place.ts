/** Длиннее — не место, а чужой груз в cookie и `Location`. */
const MAX_PLACE = 1024;

/**
 * Куда вернуть после входа и выхода: адрес своего источника вне служебных
 * `/_…`, иначе корень первого из `origins`. Всегда полный адрес: путь
 * `//чужой.сайт` сам по себе увёл бы на чужой сайт.
 * @see ./own-place.test.ts
 */
export const ownPlace = (
  address: string | null,
  origins: readonly string[],
): string => {
  const root = `${origins[0] ?? ''}/`;
  if (address === null || !URL.canParse(address)) return root;
  const url = new URL(address);
  // У `blob:` источник внутреннего адреса: схема проверяется отдельно.
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return root;
  if (!origins.includes(url.origin)) return root;
  if (url.pathname.startsWith('/_')) return root;
  url.username = '';
  url.password = '';
  return url.href.length <= MAX_PLACE ? url.href : root;
};
