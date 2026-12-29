import {
  type FormattedText,
  type LimitCut,
  type MessengerCapabilities,
  TextLength,
} from 'dmg-ui/chat-ui';
import { ExampleFit } from './example-fit';
import { STUB_REF } from './example-limits.const';
import type {
  NoticeButton,
  NoticeLink,
  NoticeOutlink,
} from './example-limits.types';

/**
 * Мера уведомления для CH-01 — как его строит беседа (`notice`): текст
 * представления (меряются видимые слова), варианты-действия с подписью из Def, затем по
 * варианту на ссылку со своей подписью из `links` или подписью экрана-цели;
 * кнопки-ссылки (D-UI-168) — с
 * подписью из Def и адресом из данных примера, у мессенджера без
 * `capabilities.links` — строками в конце текста (как `LinkText` беседы).
 * Без вариантов текст меряется по `text`, с ними — по `textWithOptions`;
 * кнопки беседа не раскладывает — их число меряется по `options.max`. Ответ
 * действия (`reply`) меряется по `pressAnswer` (D-UI-147).
 */
export class NotificationLimits {
  private readonly fit: ExampleFit;

  constructor(private readonly capabilities: MessengerCapabilities) {
    this.fit = ExampleFit.notice(capabilities);
  }

  /** Нарушения уведомления с действиями и ссылками — без текста и данных. */
  check(
    text: FormattedText,
    links: readonly NoticeLink[],
    actions: readonly NoticeButton[] = [],
    outlinks: readonly NoticeOutlink[] = [],
  ): string[] {
    const buttons = this.capabilities.links !== undefined;
    // Без кнопок-ссылок беседа дописывает подписи в конец текста: через
    // пустую строку, каждая своей строкой (`LinkText`).
    const shown =
      buttons || outlinks.length === 0
        ? text
        : [
            ...text,
            {
              text: `\n\n${outlinks.map(({ label }) => label).join('\n')}`,
              styles: [],
            },
          ];
    const message = this.fit
      .cuts({
        kind: 'text',
        text: shown,
        options: [...actions, ...links].map(({ label }) => ({
          ref: STUB_REF,
          label,
        })),
        ...(buttons && outlinks.length > 0
          ? {
              links: outlinks.map(({ label, link }) => ({ label, url: link })),
            }
          : {}),
      })
      .flatMap((cut) => this.line(cut, links, actions, outlinks));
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

  /**
   * Строка разреза. Подпись варианта (`label`) — по номеру среди вариантов
   * меры: сначала действия, затем ссылки на экраны. Разрез `link` — по
   * номеру кнопки-ссылки: адрес сверх `links.url` (байты) или подпись сверх
   * `options.label`.
   */
  private line(
    cut: LimitCut,
    links: readonly NoticeLink[],
    actions: readonly NoticeButton[],
    outlinks: readonly NoticeOutlink[],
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
        const what =
          actions.length === 0 && outlinks.length === 0
            ? 'ссылок'
            : 'действий и ссылок';
        return [`${what} больше лимита ${ExampleFit.measure(cut)}`];
      }
      case 'link': {
        const outlink = outlinks[cut.index ?? 0];
        const name = outlink?.name ?? '';
        const what =
          outlink !== undefined && this.isAddress(outlink)
            ? 'адрес'
            : 'подпись';
        return [
          `ссылка ${name}: ${what} длиннее лимита ${ExampleFit.measure(cut)}`,
        ];
      }
      default: {
        const unknownLimit: never = cut.limit;
        throw new Error(
          `NotificationLimits: неизвестный лимит ${unknownLimit}`,
        );
      }
    }
  }

  /**
   * Разрез `link` об адресе — по самой ссылке: её адрес в байтах UTF-8
   * длиннее `links.url` (страж такую ссылку снимает, подпись не меряет);
   * иначе разрез о подписи. Единица и предел разреза не различают: у подписи
   * в `utf8` предел может совпасть с `links.url`.
   */
  private isAddress(outlink: NoticeOutlink): boolean {
    const url = this.capabilities.links?.url;
    return (
      url !== undefined && new TextLength('utf8').ofString(outlink.link) > url
    );
  }
}
