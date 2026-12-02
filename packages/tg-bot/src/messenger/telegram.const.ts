import type { Accent, MessengerCapabilities, MomentShow } from 'dmg-ui/chat-ui';
import type { ButtonStyle } from '../bot-api/bot-api.types';

/**
 * Возможности Telegram (D-UI-61, D-UI-140, D-UI-141). Единица текста не
 * названа в Bot API — `utf16`, самая строгая из мер для не-BMP; число кнопок и
 * длина подписи не подтверждены — 100 и 64. Сообщество: пять сигналов,
 * операции `exclude`, `approve` и `decline` и темы с лимитом названия 128
 * UTF-16; `invite` не объявлена (CH-03 запретит такую реакцию). Кнопки-ссылки —
 * предел длины адреса 2048: документацией Bot API не подтверждён, допущение
 * как число кнопок в ряду (D-UI-142).
 */
export const TELEGRAM_CAPABILITIES: MessengerCapabilities = {
  name: 'telegram',
  kinds: ['text'],
  edit: true,
  text: { max: 4096, unit: 'utf16' },
  textWithOptions: { max: 4096, unit: 'utf16' },
  options: { max: 100, label: { max: 64, unit: 'utf16' }, ref: 64 },
  pressAnswer: { max: 200, unit: 'utf16' },
  form: false,
  initiative: { kind: 'afterContact' },
  community: {
    signals: ['joined', 'left', 'added', 'removed', 'requested'],
    operations: ['exclude', 'approve', 'decline'],
    topic: { title: { max: 128, unit: 'utf16' } },
  },
  links: { url: 2048 },
};

/** Тексты Telegram: заглушка пустого текста (Bot API требует 1–4096) и подпись строки выбора. */
export const TELEGRAM_TEXTS = {
  empty: '…',
  chosen: 'Твой выбор: ',
} as const;

/** Акцент варианта → цвет кнопки (D-UI-67): `positive` — `success`. */
export const ACCENT_STYLES: Readonly<Record<Accent, ButtonStyle>> = {
  primary: 'primary',
  positive: 'success',
  danger: 'danger',
};

/** Вид показа момента → `date_time_format` (D-UI-67). */
export const MOMENT_FORMATS: Readonly<Record<MomentShow, string>> = {
  date: 'd',
  time: 't',
  dateTime: 'dt',
  relative: 'r',
};

/** Пределы Bot API и лога. */
export const TELEGRAM_LIMITS = {
  /** Текст сообщения, UTF-16. */
  text: 4096,
  /** `callback_data`, байт UTF-8. */
  callbackData: 64,
  /** Описание отказа в логе, знаков. */
  description: 200,
  /**
   * Кнопок в ряду инлайн-клавиатуры (D-UI-137). Документацией Bot API не
   * подтверждено — допущение, как число кнопок и длина подписи в
   * `TELEGRAM_CAPABILITIES`: ряд шире режется, отказа 400 у шкалы не будет.
   */
  row: 8,
} as const;

/**
 * Запрос внутреннего адреса Telegram (`tg://resolve?…`, `tg://user?…`):
 * только печатный ASCII без невидимых знаков — `Cc` и `Cf` в него не входят.
 */
const TG_QUERY = '[A-Za-z0-9_=&.-]*';

/**
 * Адрес ссылки — `http`, `https` и из `tg` только `tg://resolve` и `tg://user`
 * (профиль): `tg://login`, `tg://proxy`, `tg://join` под чужой подписью —
 * фишинг. Прочее остаётся текстом без ссылки.
 */
export const LINK_SCHEMES = new RegExp(
  `^(?:https?://\\S+|tg://(?:resolve|user)(?:\\?${TG_QUERY})?)$`,
  'i',
);

/**
 * Внутренний адрес Telegram, допустимый URL-кнопкой (D-UI-142): только
 * `tg://resolve` и `tg://user` — как у текстовых ссылок; внешний адрес
 * проверяется `ExternalUrl` ядра. Запрос — `TG_QUERY`: невидимый знак в нём
 * подделывает знакомый адрес.
 */
export const TELEGRAM_URL_SCHEMES = new RegExp(
  `^tg://(?:resolve|user)(?:\\?${TG_QUERY})?$`,
  'i',
);

/** Каноническое десятичное целое > 0: собеседник (личный чат), `message_id`, участник группы. */
export const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

/** Каноническое десятичное целое < 0: группа и супергруппа. */
export const NEGATIVE_INTEGER = /^-[1-9][0-9]*$/;

/** Разделитель между текстом ушедшего экрана и строкой выбора. */
export const CHOSEN_SEPARATOR = '\n-----\n';

/** Предпросмотр ссылок выключен у всех сообщений. */
export const NO_PREVIEW = { is_disabled: true } as const;
