import type { InstanceView } from 'dmg-ui';
import {
  type AppChatViews,
  type ComposedMessage,
  type LimitCut,
  type Message,
  type MessengerCapabilities,
  ScreenComposer,
} from 'dmg-ui/chat-ui';
import { ExampleFit } from './example-fit';
import { STUB_REF } from './example-limits.const';

/**
 * Мера показа экрана для CH-01: показ с «Назад» (худший случай), каждое
 * сообщение — подгонкой стража; номера сообщения и варианта — с 1. Дефект
 * представления — бросок `compose`, строку о нём пишет `ExampleLimits`.
 */
export class ScreenLimits {
  private readonly composer: ScreenComposer;
  private readonly fit: ExampleFit;

  constructor(views: AppChatViews, capabilities: MessengerCapabilities) {
    this.composer = new ScreenComposer(views, capabilities);
    this.fit = ExampleFit.screen(capabilities);
  }

  /** Сообщения показа вида — вызов представления; его дефект — бросок. */
  compose(view: InstanceView): readonly ComposedMessage[] {
    return this.composer.compose(view, true).messages;
  }

  /** Нарушения сообщений показа — без текста примера и данных вида. */
  check(messages: readonly ComposedMessage[]): string[] {
    return messages.flatMap((message, index) =>
      this.fit
        .cuts(ScreenLimits.message(message))
        .flatMap((cut) => ScreenLimits.line(cut, index + 1)),
    );
  }

  /** Сообщение вида → сообщение порта: подписи вида, ссылки — заглушки. */
  private static message(message: ComposedMessage): Message {
    switch (message.kind) {
      case 'text':
        return {
          kind: 'text',
          text: message.text,
          options: message.options.map(({ label }) => ({
            ref: STUB_REF,
            label,
          })),
          ...(message.links === undefined ? {} : { links: message.links }),
        };
      default: {
        const unknownKind: never = message.kind;
        throw new Error(
          `ScreenLimits: неизвестный вид сообщения ${unknownKind}`,
        );
      }
    }
  }

  /** Строка разреза сообщения `n`; лимит числа вариантов — не нарушение. */
  private static line(cut: LimitCut, n: number): string[] {
    switch (cut.limit) {
      case 'text':
      case 'textWithOptions':
      case 'pressAnswer':
        return [
          `сообщение ${n} длиннее лимита ${cut.limit} ${ExampleFit.measure(cut)}`,
        ];
      case 'label':
        return [
          `сообщение ${n}, вариант ${(cut.index ?? 0) + 1}: подпись длиннее лимита ${ExampleFit.measure(cut)}`,
        ];
      case 'link':
        return [
          `сообщение ${n}, ссылка ${(cut.index ?? 0) + 1}: длиннее лимита ${ExampleFit.measure(cut)}`,
        ];
      case 'options':
        return [];
      default: {
        const unknownLimit: never = cut.limit;
        throw new Error(`ScreenLimits: неизвестный лимит ${unknownLimit}`);
      }
    }
  }
}
