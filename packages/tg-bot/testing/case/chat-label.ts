/** Эмодзи и их склейки: в тексте кнопок web Telegram `/k/` их нет. */
const EMOJI = /\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|\u{20E3}/gu;

/**
 * Подпись для сверки (D-UI-210, D-UI-214): без эмодзи, пробелы сжаты — одна
 * у мира и панели живого прогона; подпись только из эмодзи сравнивается
 * точно. Метку состояния кнопки (`🚫`, `✅`) кейс
 * поэтому не различает: её проверяет тест мира по `labels()`. Файл без
 * импортов: панель берёт его в скрипт вкладки как есть.
 */
export class ChatLabel {
  private constructor() {}

  /** Без эмодзи, пробелы сжаты. */
  static plain(text: string): string {
    return text.replace(EMOJI, '').replace(/\s+/g, ' ').trim();
  }

  /** Подписи равны без эмодзи; пусто без эмодзи хоть с одной стороны (`👍`) — точно, как есть. */
  static same(a: string, b: string): boolean {
    const x = ChatLabel.plain(a);
    // Пусто с одной стороны — с другой нет: `x === y` уже ложно; обе пусты — точно.
    return x === ChatLabel.plain(b) && (x !== '' || a === b);
  }
}
