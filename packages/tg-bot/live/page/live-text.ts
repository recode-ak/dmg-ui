import { ChatLabel } from '../../testing/case/chat-label';

/** Текст сообщения: адресат из пометки dev-режима и тело без неё. */
export type LiveAddressed = {
  readonly to: string | undefined;
  readonly body: string;
};

/** Тексты сверки панели (D-UI-214): без эмодзи, пометка адресата, шаблоны dev-режима. */
export class LiveText {
  private constructor() {}

  /** Без эмодзи, пробелы сжаты (`ChatLabel`): так сверяются обе стороны — кейс и экран. */
  static plain(text: string): string {
    return ChatLabel.plain(text);
  }

  /** `plain(where)` содержит `plain(fragment)`. */
  static has(where: string, fragment: string): boolean {
    return LiveText.plain(where).includes(LiveText.plain(fragment));
  }

  /** Подписи равны без эмодзи — как в мире (`ChatLabel`). */
  static same(a: string, b: string): boolean {
    return ChatLabel.same(a, b);
  }

  /**
   * Адресат по пометке `mark` (шаблон с `{name}` и переводом строки, D-UI-213):
   * первая строка до `\n` — только `\n`, имя с `\r` или U+2028 целое.
   */
  static addressed(text: string, mark: string): LiveAddressed {
    const [prefix = '', suffix = ''] = mark.replace(/\n$/, '').split('{name}');
    const [first = '', ...rest] = text.split('\n');
    if (
      rest.length === 0 ||
      first.length < prefix.length + suffix.length + 1 ||
      !first.startsWith(prefix) ||
      !first.endsWith(suffix)
    ) {
      return { to: undefined, body: text };
    }
    return {
      to: first.slice(prefix.length, first.length - suffix.length),
      body: rest.join('\n'),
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
