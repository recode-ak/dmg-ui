import {
  type InstanceView,
  type NotificationPreview,
  ScreenHelp,
} from 'dmg-ui';
import * as v from 'valibot';
import { LinkText } from '../message/link-text';
import type { Message } from '../message/message.types';
import { MessengerCapabilitiesSchema } from '../messenger/capabilities-schema';
import { MessageFit } from '../messenger/message-fit';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import { HelpText } from '../view/help-text';
import { ScreenComposer } from '../view/screen-composer';
import { HELP_SECTION_TEXTS } from './conversation.const';
import { ConversationReplies } from './conversation-replies';
import { HelpSections } from './help-sections';
import type {
  HelpPreview,
  HelpPreviewMessages,
  HelpSectionKey,
} from './help-sections.types';
import { OptionLayout } from './option-layout';
import { RefTable } from './ref-table';

/** Эпоха ссылок превью: ссылки детерминированы — снимки не плывут. */
const PREVIEW_EPOCH = 'prvw0';
/** Номер экрана превью: живого экрана нет. */
const PREVIEW_SERIAL = 0;

/**
 * Сообщения вида, уведомления и справки о беседе без беседы (D-UI-183): те же
 * части, что у показа беседы, — сборщик показа (`ScreenComposer`: шапка,
 * «Назад», ссылки), показ беседы (`ConversationReplies`: ряды, первая
 * страница с «Ещё», кнопки уведомления, справка с разделами) и подгонка под мессенджер
 * (`MessageFit`, как у `LimitedMessenger`). Ссылки вариантов — из своей
 * таблицы на каждый вызов: непустые, различимые, никуда не ведут. Для
 * снимков и альбома продукта; раскладка под конкретный мессенджер — у
 * его порта.
 * @see message-preview.test.ts
 */
export class MessagePreview {
  private readonly composer: ScreenComposer;
  private readonly fit: MessageFit;

  /** Возможности не по схеме — бросок при сборке. */
  constructor(
    private readonly views: AppChatViews,
    private readonly capabilities: MessengerCapabilities,
  ) {
    v.parse(MessengerCapabilitiesSchema, capabilities);
    this.composer = new ScreenComposer(views, capabilities);
    this.fit = new MessageFit(capabilities);
  }

  /** Сообщения вида первой страницы; `back` — путь беседы не пуст («Назад»). */
  screen(
    view: InstanceView,
    options: { readonly back?: boolean } = {},
  ): readonly Message[] {
    const composed = this.composer.compose(view, options.back === true);
    return this.replies()
      .screen(composed, view, PREVIEW_SERIAL)
      .map((message) => this.fitted(message));
  }

  /**
   * Сообщение уведомления: текст представления, ряд действий, переходы и
   * ссылки наружу — как у доставки беседы (`ConversationNotices`); без
   * кнопок-ссылок у мессенджера — ссылки текстом (D-UI-168).
   */
  notification(preview: NotificationPreview): Message {
    const text = this.views
      .notification(preview.notification)
      .text(preview.data);
    const message = this.replies().notice(
      preview.notification,
      text,
      preview.links,
      preview.actions.map((action) => ({
        notification: preview.notification,
        action,
        input: undefined,
      })),
      preview.outlinks.map((outlink) => ({
        notification: preview.notification,
        ...outlink,
      })),
    );
    return this.fitted(
      this.capabilities.links === undefined
        ? LinkText.message(message)
        : message,
    );
  }

  /**
   * Справка о беседе: оглавление (справка экрана `view`, без него — общая) и
   * каждый раздел — как их показывает беседа (`ConversationHelp`) этому
   * мессенджеру; приложение — то, чьи разделы. В текстах продукта слот не
   * своей строки — бросок, как у сборки бесед.
   */
  help(preview: HelpPreview): HelpPreviewMessages {
    const { app, view } = preview;
    if (preview.texts !== undefined) {
      HelpSections.assertSlots('MessagePreview', preview.texts);
    }
    const texts = preview.texts ?? HELP_SECTION_TEXTS;
    const sections = HelpSections.of({
      app,
      views: this.views,
      capabilities: this.capabilities,
      links: preview.links === true,
      ...(preview.start === undefined ? {} : { start: preview.start }),
      texts,
    });
    const sheet = new ScreenHelp(app);
    const body =
      view === undefined
        ? HelpText.general(sheet.general())
        : HelpText.of(
            this.composer.talkHelp(
              sheet.of(view),
              view,
              preview.wizard === true,
            ),
          );
    const message = (open: HelpSectionKey | 'index') =>
      this.fitted(
        this.replies().help({
          body,
          sections,
          open,
          live: view !== undefined,
          wizard: preview.wizard === true,
          texts,
        }),
      );
    return {
      index: message('index'),
      sections: sections.map(({ key }) => ({ key, message: message(key) })),
    };
  }

  private replies(): ConversationReplies {
    return new ConversationReplies(
      this.views,
      new RefTable(PREVIEW_EPOCH),
      new OptionLayout(this.capabilities.options.max),
    );
  }

  private fitted(message: Message): Message {
    return this.fit.message(message).value;
  }
}
