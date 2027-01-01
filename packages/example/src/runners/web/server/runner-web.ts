import { InProcEventBus } from 'dmg-core/app';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiNotifier, UiServer } from 'dmg-ui/server';
import { PageHost } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { exampleSubjectWire } from '../example-subject.wire';
import { DelayedDispatch } from './delayed-dispatch';
import { ExampleCallers } from './example-callers';
import { PLACES } from './runner-web.const';
import type { RunnerWebSpec } from './runner-web.types';
import { PAGES_PRODUCT } from './web-product';

/**
 * Сборка примера без сети: учебное приложение над каталогом данных, сервер
 * UI с «медленным сервером», хост страничного канала и уведомитель. Не знает
 * ни сокета, ни окружения: привязку к сети делает `WebServer`.
 */
export class RunnerWeb {
  private closed = false;

  protected constructor(
    readonly host: PageHost<ExampleUser>,
    private readonly delayed: DelayedDispatch<ExampleUser>,
    private readonly stopNotifier: () => void,
    private readonly rights: ExampleCallers | undefined,
  ) {}

  static assemble(spec: RunnerWebSpec): RunnerWeb {
    const { logger } = spec;
    const { app, codes, open } = spec.product ?? PAGES_PRODUCT;
    const context = { bus: new InProcEventBus(logger), logger };
    const example = new ExampleApp(
      {
        mode: 'test',
        dataDir: spec.dataDir,
        users: EXAMPLE_PEOPLE.map((person) => person.uuid),
      },
      context,
    );
    const dispatch = new ApiAppDispatch(example.api);
    const rights = open ? new ExampleCallers(example.callers) : undefined;
    const callers = rights ?? example.callers;
    const delayed = new DelayedDispatch({
      inner: dispatch,
      delayMs: spec.delayMs,
      ...(spec.wait === undefined ? {} : { wait: spec.wait }),
    });
    const server = new UiServer({
      app,
      set: app.set,
      dispatch: delayed,
      context,
    });
    const host = new PageHost({
      app,
      server,
      tokens: spec.tokens,
      callers,
      places: PLACES,
      logger,
      subjectToWire: exampleSubjectWire.toWire,
    });
    // Уведомитель берёт обычный вызов: задержка касается только действий человека.
    const notifier = new UiNotifier({
      app,
      codes: codes(app),
      dispatch,
      people: PLACES,
      callers,
      delivery: host.delivery,
      // Журнал операций серверу примера не нужен; дефект кода уведомления UiNotifier пишет в лог сам.
      observer: { record: () => {} },
      context,
    });
    return new RunnerWeb(host, delayed, notifier.start(), rights);
  }

  /**
   * Учебное: сменить человеку право `admin` и разослать новый контекст его
   * соединениям. Только у раннера, открытого без входа; иначе без действия.
   */
  async switchAdmin(uuid: string): Promise<void> {
    if (this.rights === undefined) return;
    this.rights.setAdmin(uuid, !this.rights.isAdmin(uuid));
    await this.host.renew(uuid);
  }

  /** Отписывает уведомитель и освобождает задержанный вызов (он не исполняется); повторно — без действия. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.stopNotifier();
    this.delayed.close();
  }
}
