/** Эмодзи и их склейки: в `innerText` кнопок web Telegram их нет, а кейс может их написать. */
const EMOJI = /\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|\u{20E3}/gu;

/** Текст сообщения: адресат из пометки dev-режима и тело без неё. */
export type LiveAddressed = {
  readonly to: string | undefined;
  readonly body: string;
};

/** Тексты сверки панели (D-UI-214): без эмодзи, пометка адресата, шаблоны dev-режима. */
export class LiveText {
  private constructor() {}

  /** Без эмодзи, пробелы сжаты: так сверяются обе стороны — кейс и экран. */
  static plain(text: string): string {
    return text.replace(EMOJI, '').replace(/\s+/g, ' ').trim();
  }

  /** `plain(where)` содержит `plain(fragment)`. */
  static has(where: string, fragment: string): boolean {
    return LiveText.plain(where).includes(LiveText.plain(fragment));
  }

  /** Подписи равны без эмодзи. */
  static same(a: string, b: string): boolean {
    return LiveText.plain(a) === LiveText.plain(b);
  }

  /**
   * Адресат по пометке `mark` (шаблон с `{name}` и переводом строки, D-UI-213):
   * первая строка до `\n` — только `\n`, имя с `\r` или U+2028 целое.
   */
  static addressed(text: string, mark: string): LiveAddressed {
    const [prefix = '', suffix = ''] = mark.replace(/\n$/, '').split('{name}');
    const cut = text.indexOf('\n');
    if (cut < 0) return { to: undefined, body: text };
    const first = text.slice(0, cut);
    if (
      first.length < prefix.length + suffix.length + 1 ||
      !first.startsWith(prefix) ||
      !first.endsWith(suffix)
    ) {
      return { to: undefined, body: text };
    }
    return {
      to: first.slice(prefix.length, first.length - suffix.length),
      body: text.slice(cut + 1),
    };
  }

  /** Шаблон с `{key}`, `{name}` — подставленный. */
  static fill(
    template: string,
    values: Readonly<Record<string, string>>,
  ): string {
    return template.replace(
      /\{(\w+)\}/g,
      (all, name: string) => values[name] ?? all,
    );
  }
}
