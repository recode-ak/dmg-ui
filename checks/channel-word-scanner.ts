import type { SourceFile } from './source-tree';
import type { Violation } from './violation.types';

/** Списки слов сканера: латинские, русские точные и русские основы. */
export type ChannelWords = {
  exact: string[];
  exactRu: string[];
  stems: string[];
};

/** Поиск слов канала в тексте: текст режется на слова, сравнение по целым словам. Без аргумента — список ядра (сообщение, кнопка, страница, URL, мессенджеры); `chatUi()` — список пакета диалогового канала (слова конкретного мессенджера и его API); `webUi()` — список страничного пакета (названия фреймворков и мессенджеров). */
export class ChannelWordScanner {
  /** Латинские слова: токен равен слову, допускается множественное `s`/`es`. Расширяется решением в `decisions` пакета. */
  protected static readonly EXACT = [
    'button',
    'page',
    'url',
    'uri',
    'href',
    'http',
    'https',
    'webhook',
    'deeplink',
    'telegram',
    'slack',
    'whatsapp',
    'discord',
    'tg',
    'chat',
    'bot',
    'chatbot',
  ];

  /** Русские слова: токен равен слову с падежным окончанием (бот, бота, ботов). */
  protected static readonly EXACT_RU = ['бот', 'чат'];

  /** Русские основы: токен начинается с основы (сообщение, кнопок, страницу, телеграмм). */
  protected static readonly STEMS = [
    'сообщени',
    'кнопк',
    'кнопок',
    'страниц',
    'телеграм',
  ];

  /** Слова пакета диалогового канала: конкретный мессенджер и поля его API; общие слова (сообщение, кнопка, чат, бот) разрешены. */
  protected static readonly CHAT_UI: ChannelWords = {
    exact: [
      'telegram',
      'tg',
      'whatsapp',
      'slack',
      'discord',
      'viber',
      'grammy',
      'telegraf',
      'baileys',
      'twilio',
      'webhook',
      'keyboard',
      'markup',
      'mrkdwn',
    ],
    exactRu: [],
    stems: ['телеграм', 'ватсап', 'вотсап', 'слак', 'клавиатур'],
  };

  /**
   * Слова страничного пакета: фреймворки и мессенджеры — контракт подписки
   * нейтрален к фреймворку. Русских основ фреймворков нет: основа «реакт»
   * поймала бы «реактивность». Общие слова канала (страница, URL) разрешены.
   * `solid-js` не ловится: дефис режет его на «solid» и «js», а «solid» — слово.
   */
  protected static readonly WEB_UI: ChannelWords = {
    exact: [
      'svelte',
      'sveltekit',
      'sveltejs',
      'react',
      'reactjs',
      'preact',
      'vue',
      'vuejs',
      'nuxt',
      'nextjs',
      'solidjs',
      'angular',
      'lit',
      'jsx',
      'htmx',
      'alpine',
      'jquery',
      'qwik',
      'telegram',
      'tg',
      'whatsapp',
      'slack',
      'discord',
      'viber',
    ],
    exactRu: [],
    stems: ['телеграм', 'ватсап', 'вотсап', 'слак', 'дискорд', 'вайбер'],
  };

  protected static readonly TOKEN =
    /\p{Lu}{2,}s?(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lu}+/gu;

  /**
   * Точечное исключение: проверка схемы адреса снаружи знает только схемы и
   * разделители — это знание ядра, а не канала (D-UI-142, `ExternalUrl`).
   * Только сам класс и его тест: соседние файлы ядра проверяются как прежде.
   */
  protected static readonly EXEMPT: readonly string[] = [
    'packages/core/src/address/external-url.ts',
    'packages/core/src/address/external-url.test.ts',
    // Тест ссылок `dmg-ui/text`: адреса — его данные (D-UI-230).
    'packages/core/src/text/marked-text.link.test.ts',
  ];

  /**
   * Исключение по паре «файл + дословная строка»: реэкспорт `ExternalUrl` в
   * корне ядра — его имя и путь к нему и есть слова канала, а другого способа
   * назвать класс в корне нет (D-UI-142). Пара проверяется целиком: соседняя
   * строка того же файла и та же строка в другом файле — нарушения.
   */
  protected static readonly EXEMPT_LINES: readonly {
    readonly path: string;
    readonly line: string;
  }[] = [
    {
      path: 'packages/core/src/index.ts',
      line: "export { ExternalUrl } from './address/external-url';",
    },
    // Адрес ссылки `dmg-ui/text` приходит и от собеседника: мера — та же
    // проверка ядра, и назвать её можно только по имени (D-UI-230).
    {
      path: 'packages/core/src/text/marked-link.ts',
      line: "import { ExternalUrl } from '../address/external-url';",
    },
    {
      path: 'packages/core/src/text/marked-link.ts',
      line: 'return ExternalUrl.isSafe(address);',
    },
  ];

  protected readonly exactPattern: RegExp;

  constructor(
    protected readonly words: ChannelWords = {
      exact: ChannelWordScanner.EXACT,
      exactRu: ChannelWordScanner.EXACT_RU,
      stems: ChannelWordScanner.STEMS,
    },
  ) {
    const latin = `^(?:${words.exact.join('|')})(?:s|es)?$`;
    const russian = `^(?:${words.exactRu.join('|')})(?:а|у|ом|е|ы|ов|ам|ами|ах)?$`;
    this.exactPattern = new RegExp(
      words.exactRu.length > 0 ? `${latin}|${russian}` : latin,
    );
  }

  /** Сканер со списком слов пакета `chat-ui`. */
  static chatUi(): ChannelWordScanner {
    return new ChannelWordScanner(ChannelWordScanner.CHAT_UI);
  }

  /** Сканер со списком слов пакета `web-ui`. */
  static webUi(): ChannelWordScanner {
    return new ChannelWordScanner(ChannelWordScanner.WEB_UI);
  }

  /** Нарушение на каждую строку, где есть слово канала; файлы из `EXEMPT` и пары из `EXEMPT_LINES` не проверяются. */
  scan(files: SourceFile[]): Violation[] {
    const found: Violation[] = [];
    for (const file of files) {
      if (ChannelWordScanner.EXEMPT.includes(file.path)) continue;
      file.lines().forEach((text, index) => {
        if (ChannelWordScanner.exemptLine(file.path, text)) return;
        if (this.hasChannelWord(text)) {
          found.push({ file: file.path, line: index + 1, text: text.trim() });
        }
      });
    }
    return found;
  }

  /** Строка названа исключением целиком: файл и текст совпали, а не одно слово. */
  protected static exemptLine(path: string, text: string): boolean {
    return ChannelWordScanner.EXEMPT_LINES.some(
      (pair) => pair.path === path && pair.line === text.trim(),
    );
  }

  protected hasChannelWord(line: string): boolean {
    return (line.match(ChannelWordScanner.TOKEN) ?? []).some((token) =>
      this.isChannelWord(token.toLowerCase()),
    );
  }

  protected isChannelWord(word: string): boolean {
    return (
      this.exactPattern.test(word) ||
      this.words.stems.some((stem) => word.startsWith(stem))
    );
  }
}
