// Проверка адреса кнопки-ссылки (D-UI-142): нейтральное знание ядра — что
// вообще допустимо открыть снаружи приложения. Схема проверяется здесь, а
// правила конкретного канала (например, разрешённые схемами мессенджера
// внутренние адреса) остаются каналу.

/** Пробелы, управляющие и форматирующие знаки: ломают разбор адреса. */
const BROKEN = /[\s\p{Cc}\p{Cf}]/u;

/** Схема с разделителем: только `http`, `https`; регистр не важен. */
const SCHEME = /^https?:\/\//i;

/** Хост: буквы, цифры, дефис, точка; целиком — `[IPv6]`. */
const HOST = /^[\p{L}\p{N}](?:[\p{L}\p{N}.-]*[\p{L}\p{N}])?$/u;

/** Хост в квадратных скобках: адрес IPv6 в шестнадцатеричных знаках. */
const HOST_V6 = /^\[[0-9A-Fa-f:.]+\]$/;

/** Порт после двоеточия. */
const PORT = /^\d*$/;

/**
 * Адрес, безопасный для перехода снаружи (D-UI-142): `http` или `https` с
 * непустым хостом, без `userinfo`, без пробелов, управляющих знаков и
 * обратной косой. Не бросает: адрес из окружения — значение `false`, а не
 * падение экрана. Длину адреса проверяет канал: её предел —
 * возможность канала (`capabilities.links.url`), не знание ядра.
 */
export const ExternalUrl = {
  isSafe(url: string): boolean {
    if (url === '' || BROKEN.test(url) || url.includes('\\')) return false;
    if (!SCHEME.test(url)) return false;
    const rest = url.slice(url.indexOf('://') + 3);
    const end = rest.search(/[/?#]/);
    const authority = end === -1 ? rest : rest.slice(0, end);
    const colon = authority.startsWith('[')
      ? authority.indexOf(':', authority.indexOf(']') + 1)
      : authority.indexOf(':');
    const host = colon === -1 ? authority : authority.slice(0, colon);
    const port = colon === -1 ? '' : authority.slice(colon + 1);
    if (host === '') return false;
    const known = host.startsWith('[') ? HOST_V6.test(host) : HOST.test(host);
    if (!known) return false;
    return port === '' || PORT.test(port);
  },
} as const;
