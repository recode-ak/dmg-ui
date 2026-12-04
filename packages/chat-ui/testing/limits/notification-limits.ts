import {
  type LimitCut,
  type MessengerCapabilities,
  TextBuilder,
} from 'dmg-ui/chat-ui';
import { ExampleFit } from './example-fit';
import { STUB_REF } from './example-limits.const';
import type { NoticeButton, NoticeLink } from './example-limits.types';

/**
 * Мера уведомления для CH-01 — как его строит беседа (`notice`): текст
 * представления строкой, варианты-действия с подписью из Def, затем по
 * варианту на ссылку с подписью экрана-цели. Без вариантов текст меряется по
 * `text`, с ними — по `textWithOptions`; кнопки беседа не раскладывает — их
 * число меряется по `options.max`. Ответ действия (`reply`) меряется по
 * `pressAnswer` (D-UI-147).
 */
export class NotificationLimits {
  private readonly fit: ExampleFit;

  constructor(capabilities: MessengerCapabilities) {
    this.fit = ExampleFit.notice(capabilities);
  }

  /** Нарушения уведомления с действиями и ссылками — без текста и данных. */
  check(
    text: string,
    links: readonly NoticeLink[],
    actions: readonly NoticeButton[] = [],
  ): string[] {
    const message = this.fit
      .cuts({
        kind: 'text',
        text: TextBuilder.of(text),
        options: [...actions, ...links].map(({ label }) => ({
          ref: STUB_REF,
          label,
        })),
      })
      .flatMap((cut) => NotificationLimits.line(cut, links, actions));
    const replies = actions.flatMap(({ name, reply }) =>
      this.fit
        .answerCuts(reply)
        .map(
          (cut) =>
            `действие ${name}: ответ длиннее лимита ${cut.limit} ${ExampleFit.measure(cut)}`,
        ),
    );
    return [...message, ...replies];
  }

  /** Строка разреза; подпись — по действию или ссылке с номером варианта. */
  private static line(
    cut: LimitCut,
    links: readonly NoticeLink[],
    actions: readonly NoticeButton[],
  ): string[] {
    switch (cut.limit) {
      case 'text':
      case 'textWithOptions':
      case 'pressAnswer':
        return [`текст длиннее лимита ${cut.limit} ${ExampleFit.measure(cut)}`];
      case 'label': {
        const index = cut.index ?? 0;
        const action = actions[index];
        if (action !== undefined) {
          return [
            `действие ${action.name}: подпись длиннее лимита ${ExampleFit.measure(cut)}`,
          ];
        }
        const link = links[index - actions.length];
        const target = link === undefined ? '' : ` на ${link.screen}`;
        return [
          `ссылка${target}: подпись длиннее лимита ${ExampleFit.measure(cut)}`,
        ];
      }
      case 'options': {
        const what = actions.length === 0 ? 'ссылок' : 'действий и ссылок';
        return [`${what} больше лимита ${ExampleFit.measure(cut)}`];
      }
      case 'link':
        // Кнопок-ссылок мера не строит: разрез — дефект меры, а не лимит.
        throw new Error('NotificationLimits: разрез link у уведомления');
      default: {
        const unknownLimit: never = cut.limit;
        throw new Error(
          `NotificationLimits: неизвестный лимит ${unknownLimit}`,
        );
      }
    }
  }
}
