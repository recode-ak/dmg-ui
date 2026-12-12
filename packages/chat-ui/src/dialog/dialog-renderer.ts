import type { InstanceView, NotificationPreview } from 'dmg-ui';
import { PlainText } from '../message/plain-text';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';
import { ScreenComposer } from '../view/screen-composer';
import type { ComposedMessage } from '../view/view.types';

/** Предел текста и подписей с запасом: тексты примеров не режутся. */
const ROOMY_TEXT = { max: 1_000_000, unit: 'utf16' } as const;

/** Возможности по умолчанию: вариантов и длины адреса с запасом, раскладка всегда целиком. */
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
  links: { url: 1_000_000 },
};

/**
 * Рендер вида и уведомления в текст без живого диалога, канала и сервера —
 * тот же сборщик показа над представлениями: сообщение — текст и подписи
 * вариантов в скобках, сообщения — через пустую строку. Реализует порт
 * `ExampleRenderer` помощника рендера примеров.
 */
export class DialogRenderer {
  private readonly composer: ScreenComposer;

  /** Возможности по умолчанию — просторные: тексты примеров не режутся. */
  constructor(
    private readonly views: AppChatViews,
    capabilities: MessengerCapabilities = ROOMY_CAPABILITIES,
  ) {
    this.composer = new ScreenComposer(views, capabilities);
  }

  screen(view: InstanceView): string {
    return this.composer
      .compose(view, false)
      .messages.map((message) => DialogRenderer.plain(message))
      .join('\n\n');
  }

  notification(preview: NotificationPreview): string {
    return this.views.notification(preview.notification).text(preview.data);
  }

  /** Текст, кнопки-ссылки и подписи вариантов построчно; пустые части опускаются. */
  private static plain(message: ComposedMessage): string {
    const links = (message.links ?? []).map(
      (link) => `${link.label} (${link.url})`,
    );
    const labels = message.options.map((option) => `[${option.label}]`);
    return [PlainText.of(message.text), links.join('\n'), labels.join(' ')]
      .filter((part) => part !== '')
      .join('\n\n');
  }
}
