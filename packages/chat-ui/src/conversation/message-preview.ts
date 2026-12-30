import {
  type AnyUiAppDef,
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
import { HELP_CARD_TEXTS } from './conversation.const';
import { ConversationReplies } from './conversation-replies';
import { HelpDeck } from './help-deck';
import type { HelpPreview, HelpPreviewMessages } from './help-deck.types';
import { OptionLayout } from './option-layout';
import { RefTable } from './ref-table';

/** Эпоха ссылок превью: ссылки детерминированы — снимки не плывут. */
const PREVIEW_EPOCH = 'prvw0';
/** Номер экрана превью: живого экрана нет. */
const PREVIEW_SERIAL = 0;

/**
 * Сообщения вида, уведомления и справки без беседы (D-UI-183): те же
 * части, что у показа беседы, — сборщик показа (`ScreenComposer`: шапка,
 * «Назад», ссылки), показ беседы (`ConversationReplies`: ряды, первая
 * страница с «Ещё», кнопки уведомления, справка карточками) и подгонка под мессенджер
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
      .formatted(preview.data);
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
   * Справка: об экране `view` и все карточки — как их показывает беседа
   * (`ConversationHelp`) этому мессенджеру; карточки с правом тоже — субъекта
   * у превью нет. Слот не своей строки в текстах продукта, неверная или
   * длинная карточка — бросок, как у сборки бесед.
   */
  help(preview: HelpPreview): HelpPreviewMessages {
    const { app, view } = preview;
    if (preview.texts !== undefined) {
      HelpDeck.assertSlots('MessagePreview', preview.texts);
    }
    const texts = preview.texts ?? HELP_CARD_TEXTS;
    const deck = HelpDeck.of({ app, capabilities: this.capabilities, texts });
    deck.assertFits('MessagePreview', this.capabilities);
    const cards = deck.all();
    const live = view !== undefined;
    return {
      ...(view === undefined
        ? {}
        : {
            screen: this.screenHelp(
              app,
              view,
              preview.wizard === true,
              deck,
              texts.resume,
            ),
          }),
      cards: cards.map(({ key }, at) => ({
        key,
        message: this.fitted(
          this.replies().helpCard({ cards, at, live, resume: texts.resume }),
        ),
      })),
    };
  }

  private screenHelp(
    app: AnyUiAppDef,
    view: InstanceView,
    wizard: boolean,
    deck: HelpDeck,
    resume: string,
  ): Message {
    const sheet = this.composer.talkHelp(
      new ScreenHelp(app).of(view),
      view,
      wizard,
    );
    return this.fitted(
      this.replies().screenHelp(HelpText.of(sheet), deck.platform, resume),
    );
  }

  private replies(): ConversationReplies {
    return new ConversationReplies(
      this.views,
      new RefTable(PREVIEW_EPOCH),
      new OptionLayout(this.capabilities.options.max),
      this.capabilities,
    );
  }

  private fitted(message: Message): Message {
    return this.fit.message(message).value;
  }
}
