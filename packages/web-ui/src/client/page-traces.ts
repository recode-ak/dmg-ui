import { Trace, type TraceJson } from 'dmg-core';

/**
 * След на каждую операцию вкладки (открытие, действие): запрос канала
 * приложения UI. Его `requestId` исполнитель кладёт в простую команду
 * (`UcCall`), полный след сервер собирает сам. Готовый ключ формы (черновик
 * одной отправки) не сбивает счёт генератора: повтор идёт с тем же ключом.
 */
export class PageTraces {
  constructor(
    private readonly requestIds: () => string,
    private readonly channel: string,
  ) {}

  /** Ключ запроса: заданный или новый. */
  requestId(given?: string): string {
    return given ?? this.requestIds();
  }

  next(requestId?: string): TraceJson {
    return Trace.fromRequest({
      requestId: this.requestId(requestId),
      channel: { name: this.channel },
    }).toJSON();
  }
}
