import type { AnyNotificationDef } from 'dmg-ui';
import * as v from 'valibot';
import type { FormattedText } from '../message/message.types';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import type {
  AnyNotificationPresenter,
  NotificationRender,
} from './view.types';

/** Представление уведомления в беседе: текст по данным. */
export class NotificationPresenter<D extends AnyNotificationDef>
  implements AnyNotificationPresenter
{
  private constructor(
    readonly def: D,
    private readonly render: NotificationRender<D>,
  ) {}

  static for<D extends AnyNotificationDef>(
    def: D,
    render: NotificationRender<D>,
  ): NotificationPresenter<D> {
    return new NotificationPresenter(def, render);
  }

  /** Видимые слова (`PlainText`): что прочтёт человек, без оформления. */
  text(data: unknown): string {
    return PlainText.of(this.formatted(data));
  }

  /**
   * Текст с оформлением; строка представления — буквально, без стилей.
   * Данные пришли от сервера: проверка схемой уведомления, не приведение.
   */
  formatted(data: unknown): FormattedText {
    const shown = this.render(v.parse(this.def.data, data));
    return typeof shown === 'string' ? TextBuilder.of(shown) : shown;
  }
}
