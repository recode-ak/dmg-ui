// Проверка адреса кнопки-ссылки (D-UI-142): нейтральное знание ядра — что
// вообще допустимо открыть снаружи приложения. Схема проверяется здесь, а
// правила конкретного канала (например, разрешённые схемами мессенджера
// внутренние адреса) остаются каналу.

/**
 * Пробелы и знаки, которых в адресе быть не должно: управляющие (`Cc`),
 * форматирующие (`Cf`), суррогаты (`Cs`), частные (`Co`) и неприсвоенные
 * (`Cn`) — невидимый знак в хосте подделывает знакомое имя.
 */
const BROKEN = /[\s\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/u;

/** Схема с разделителем: только `http`, `https`; регистр не важен. */
const SCHEME = /^https?:\/\//i;

/**
 * Хост: только ASCII LDH — латинские буквы, цифры, дефис (IDN — через
 * `xn--`) — метками через точку, метка не пустая; целиком — `[IPv6]`.
 * Юникодные буквы и невидимые знаки в хосте дают чужое имя, неотличимое на
 * глаз: `t.mе`, `t.meㅤ`; пустая метка (`a..b`) — тот же подлог.
 */
const HOST_LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const HOST = new RegExp(`^${HOST_LABEL}(?:\\.${HOST_LABEL})*$`);

/** Хост в квадратных скобках: адрес IPv6 в шестнадцатеричных знаках. */
const HOST_V6 = /^\[[0-9A-Fa-f:.]+\]$/;

/** Порт после двоеточия: от 1 до 65535 — предел TCP/UDP. */
const MIN_PORT = 1;
const MAX_PORT = 65535;

/**
 * Адрес, безопасный для перехода снаружи (D-UI-142): `http` или `https` с
 * непустым хостом — ASCII LDH (IDN через `xn--`) или `[IPv6]`, — портом не
 * больше 65535, без `userinfo`, без пробелов и знаков `Cc`/`Cf`/`Cs`/`Co`/
 * `Cn`, без обратной косой. Не бросает: адрес из окружения — значение `false`, а не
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
    return port === '' || ExternalUrl.safePort(port);
  },

  /** Порт — цифры и значение от 1 до 65535. */
  safePort(value: string): boolean {
    if (!/^\d+$/.test(value)) return false;
    const port = Number(value);
    return port >= MIN_PORT && port <= MAX_PORT;
  },
} as const;
