import { ScreenComposer } from '../view/screen-composer';
import type { ComposedMessage } from '../view/view.types';
import { Sha256 } from './sha256';

/**
 * Отпечаток показанного вида (D-UI-46): SHA-256 (hex) канонического JSON
 * сообщений показа — фрагменты (строка, стили, ссылка) и варианты (вид, имя
 * цели, подпись) массивами без ключей. Момент и акцент добавляются в конец,
 * только если есть, — прежние отпечатки не меняются (D-UI-66). Отключённые
 * варианты (`disabled`) в отпечаток не входят: ревизии их ссылки не несут, а
 * прежние отпечатки сохранённых бесед остаются прежними (D-UI-105). У
 * строки (`row`) в конце — значение ключа: строки с одной подписью
 * различаются (D-UI-129). Ключ ряда (D-UI-148), и ключ пары действий
 * строки тоже, — объектом `{ row }` в самом конце и только когда он есть:
 * отпечатки экранов без пары прежние.
 * @see screen-fingerprint.test.ts
 */
export class ScreenFingerprint {
  private constructor(private readonly messages: readonly ComposedMessage[]) {}

  /** 64 знака hex. */
  static async of(messages: readonly ComposedMessage[]): Promise<string> {
    return Sha256.hex(new ScreenFingerprint(messages).canonical());
  }

  private canonical(): string {
    return JSON.stringify(
      this.messages.map((message) => [
        message.text.map((fragment) => [
          fragment.text,
          fragment.styles,
          fragment.link ?? null,
          ...(fragment.moment === undefined
            ? []
            : [[fragment.moment.at, fragment.moment.show]]),
        ]),
        message.options
          .filter((option) => option.kind !== 'disabled')
          .map((option) => {
            const accent = ScreenComposer.accent(option);
            const { row } = option;
            return [
              option.kind,
              ScreenComposer.target(option) ?? null,
              option.label,
              ...(accent === undefined ? [] : [accent]),
              ...(option.kind === 'row' ? [option.value] : []),
              ...(row === undefined ? [] : [{ row }]),
            ];
          }),
        ...((message.links?.length ?? 0) === 0
          ? []
          : [(message.links ?? []).map((link) => [link.label, link.url])]),
      ]),
    );
  }
}
