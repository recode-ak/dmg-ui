import type {
  ActionOutcome,
  AddressJson,
  FormSubmission,
  LocalOutcome,
} from 'dmg-ui';
import type { PageRegionName } from 'dmg-ui/web-ui';
import type { RowButtonModel } from '../../../frontend/web-kit/region-model.types';
import { GESTURE_FAULT } from '../../../frontend/web-kit/view-texts.const';
import { completed } from './expected';
import type { ClosableRegion, GesturePort } from './gestures.types';

export type { GesturePort } from './gestures.types';

/**
 * Жесты и действия человека поверх порта клиента: открыть задачу, выполнить
 * с итогом до ответа, отметить, кнопка строки, форма, подтверждение, ссылки.
 * Наружу не бросает: сбой порта — `undefined` и фиксированная строка в
 * `report`, без данных и адресов.
 */
export class Gestures {
  constructor(
    private readonly client: GesturePort,
    private readonly report: (text: string) => void,
  ) {}

  /** Открыть карточку задачи в `main` по значению варианта (`uuid`). */
  openTask(
    taskId: string,
    revision: number,
  ): Promise<ActionOutcome | undefined> {
    return this.run(() =>
      this.client.submitInput('main', 'open', { taskId }, revision),
    );
  }

  /** Выполнить задачу карточки; итог «выполнена» показан до ответа. */
  completeTask(
    region: PageRegionName,
    revision: number,
  ): Promise<ActionOutcome | undefined> {
    return this.run(() =>
      this.client.submitInput(
        region,
        'complete',
        undefined,
        revision,
        completed,
      ),
    );
  }

  /** Отметить или снять отметку со строки по `uuid`; область — `main` или окно `modal`. */
  toggleTask(
    taskId: string,
    region: PageRegionName = 'main',
  ): Promise<LocalOutcome | undefined> {
    return this.run(() => this.client.local(region, 'toggle', { taskId }));
  }

  /**
   * Форма действия: готовый вход формы, её ключ повтора и версия правки
   * (`FormSubmission`) уходят как есть — клиент вход не приводит.
   */
  submitForm(
    region: PageRegionName,
    action: string,
    submission: FormSubmission,
    revision?: number,
  ): Promise<ActionOutcome | undefined> {
    const { input, requestId, expectedVersion } = submission;
    return this.run(() =>
      this.client.submit(region, action, input, revision, {
        requestId,
        ...(expectedVersion === undefined ? {} : { expectedVersion }),
      }),
    );
  }

  /**
   * Кнопка строки: готовый вход ключа строки уходит жестом как есть, по
   * ревизии показанного вида. Подтверждение и устаревшую ревизию решает
   * ядро, исход — по общей таблице.
   */
  rowAction(
    region: PageRegionName,
    button: Pick<RowButtonModel, 'action' | 'input'>,
    revision: number,
  ): Promise<ActionOutcome | undefined> {
    return this.run(() =>
      this.client.submitInput(region, button.action, button.input, revision),
    );
  }

  /** Действие без полей. */
  runAction(
    region: PageRegionName,
    action: string,
    revision: number,
  ): Promise<ActionOutcome | undefined> {
    return this.run(() => this.client.submit(region, action, {}, revision));
  }

  /** «Подтвердить» ожидающему подтверждению области. */
  confirm(region: PageRegionName): Promise<ActionOutcome | undefined> {
    return this.run(() => this.client.confirm(region));
  }

  /** Закрыть соседнюю или модальную область. */
  closeRegion(region: ClosableRegion): void {
    try {
      this.client.close(region);
    } catch {
      this.report(GESTURE_FAULT);
    }
  }

  /** «Повторить» отказавшей области. */
  async retry(region: PageRegionName): Promise<void> {
    await this.run(() => this.client.retry(region));
  }

  /** Ссылка записи входящих. */
  async openLink(address: AddressJson): Promise<void> {
    await this.run(() => this.client.openLink(address));
  }

  /** Переход по пути внутри страницы. */
  async follow(href: string): Promise<void> {
    await this.run(() => this.client.route(href));
  }

  /** Вызов порта: бросок и отклонение — `undefined` и строка в `report`. */
  private async run<T>(call: () => Promise<T>): Promise<T | undefined> {
    try {
      return await call();
    } catch {
      this.report(GESTURE_FAULT);
      return undefined;
    }
  }
}
