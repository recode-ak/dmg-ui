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

  next(requestId?: string): TraceJson {
    return Trace.fromRequest({
      requestId: requestId ?? this.requestIds(),
      channel: { name: this.channel },
    }).toJSON();
  }
}
