import type { MessengerPort } from '../messenger/messenger.types';
import { BUSY_AFTER_MS, BUSY_EVERY_MS } from './conversation.const';
import type { ConversationLog } from './conversation-log';

/** Отложенный вызов, возвращает отмену. */
export type After = (ms: number, run: () => void) => () => void;

/** Что нужно индикатору: порт, собеседник, лог и, если не таймер среды, `after`. */
export type ConversationBusySpec = {
  readonly messenger: MessengerPort;
  readonly peer: string;
  readonly log: ConversationLog;
  readonly after?: After;
};

/**
 * «Ответ готовится» вокруг обработки сигнала: через `BUSY_AFTER_MS` порт
 * получает `busy`, затем каждые `BUSY_EVERY_MS` до конца обработки. Обработка
 * вызова не ждёт и от него не падает; пока прежний вызов идёт, такт
 * пропускается; после неудачи в этой обработке порт больше не зовётся.
 * У порта нет `busy` — таймер не заводится.
 *
 * @see conversation-busy.test.ts
 */
export class ConversationBusy {
  private readonly after: After;

  constructor(private readonly spec: ConversationBusySpec) {
    this.after = spec.after ?? ConversationBusy.timer;
  }

  async during(run: () => Promise<void>): Promise<void> {
    const stop = this.start();
    try {
      await run();
    } finally {
      stop();
    }
  }

  /** Заводит такты; возвращает остановку, после неё новых вызовов нет. */
  private start(): () => void {
    if (this.spec.messenger.busy === undefined) return () => {};
    let cancel: () => void;
    let showing = false;
    const tick = () => {
      cancel = this.after(BUSY_EVERY_MS, tick);
      if (showing) return;
      showing = true;
      void this.show().then((shown) => {
        showing = false;
        if (shown) return;
        cancel();
      });
    };
    cancel = this.after(BUSY_AFTER_MS, tick);
    return () => cancel();
  }

  /** Один вызов порта; `false` — не дошёл или бросил, записано в лог. Не бросает. */
  private async show(): Promise<boolean> {
    const { messenger, peer, log } = this.spec;
    try {
      const delivery = await messenger.busy?.(peer);
      if (delivery === undefined || delivery.ok) return true;
      log.undelivered('busy', delivery.error.reason);
    } catch (error) {
      log.defect({ operation: 'busy' }, error);
    }
    return false;
  }

  private static timer(ms: number, run: () => void): () => void {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  }
}
