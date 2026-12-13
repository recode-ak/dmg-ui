import type { InstanceView, NotificationPreview } from 'dmg-ui';
import { MessagePreview } from '../conversation/message-preview';
import { MAX_LINK_URL } from '../message/message.const';
import type { Message } from '../message/message.types';
import { MessageRows } from '../message/message-rows';
import { PlainText } from '../message/plain-text';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';

/** Предел текста и подписей с запасом: тексты примеров не режутся. */
const ROOMY_TEXT = { max: 1_000_000, unit: 'utf16' } as const;

/** Возможности по умолчанию: вариантов с запасом, адрес — до предела схемы, раскладка всегда целиком. */
const ROOMY_CAPABILITIES: MessengerCapabilities = {
  name: 'dialog-renderer',
  kinds: ['text'],
  edit: false,
  text: ROOMY_TEXT,
  textWithOptions: ROOMY_TEXT,
  options: { max: 1_000, label: ROOMY_TEXT, ref: 64 },
  form: false,
  initiative: { kind: 'always' },
  community: { signals: [], operations: [] },
  links: { url: MAX_LINK_URL },
};

/**
 * Рендер вида и уведомления в текст без живого диалога, канала и сервера —
 * поверх `MessagePreview` (сообщения, как их собирает беседа): сообщение —
 * текст, кнопки-ссылки и варианты рядами — ряд на строку, подписи в
 * скобках (`MessageRows`, D-UI-183); уведомление — с кнопками (D-UI-183);
 * сообщения — через пустую строку. Реализует порт `ExampleRenderer`
 * помощника рендера примеров.
 */
export class DialogRenderer {
  private readonly preview: MessagePreview;

  /** Возможности по умолчанию — просторные: тексты примеров не режутся. */
  constructor(
    views: AppChatViews,
    capabilities: MessengerCapabilities = ROOMY_CAPABILITIES,
  ) {
    this.preview = new MessagePreview(views, capabilities);
  }

  screen(view: InstanceView): string {
    return this.preview
      .screen(view)
      .map((message) => DialogRenderer.plain(message))
      .join('\n\n');
  }

  notification(preview: NotificationPreview): string {
    return DialogRenderer.plain(this.preview.notification(preview));
  }

  /** Текст, кнопки-ссылки построчно, ряды вариантов построчно; пустые части опускаются. */
  private static plain(message: Message): string {
    const links = (message.links ?? []).map(
      (link) => `${link.label} (${link.url})`,
    );
    const rows = MessageRows.of(message.options).map((row) =>
      row.map((option) => `[${option.label}]`).join(' '),
    );
    return [PlainText.of(message.text), links.join('\n'), rows.join('\n')]
      .filter((part) => part !== '')
      .join('\n\n');
  }
}
