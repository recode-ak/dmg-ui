/** Сколько ждать страницу, прежде чем сказать «Нет связи». */
export const PAGE_WAIT_MS = 3_000;
/** Сколько ждать её, когда «Нет связи» уже на экране и пробует снова. */
export const PAGE_PATIENT_MS = 30_000;

type PageWorkerSpec = {
  /** Страница «Нет связи»: каждый раз новый ответ. */
  readonly lost: () => Response;
  readonly sleep: (ms: number) => Promise<void>;
};

/** Прокси без сервера за ним: идёт выкатка. */
const AWAY: readonly number[] = [502, 503, 504];

/**
 * Ответы worker: только открытие страницы, сеть всегда первая. Ничего не
 * хранит и о выпуске не знает — старой оболочки на устройстве не бывает.
 * Сломанный worker у людей быстро не снять, поэтому `answer` не отклоняется.
 * @see ./page-worker.test.ts
 */
export class PageWorker {
  private patient = false;

  constructor(private readonly spec: PageWorkerSpec) {}

  /**
   * Берётся ли worker за запрос. Файлы, сокет и данные идут мимо; служебные
   * `/_…` тоже: повтор возврата из входа отправил бы одноразовый код дважды.
   */
  static takes(
    request: Pick<Request, 'method' | 'mode' | 'destination' | 'url'>,
  ): boolean {
    return (
      request.method === 'GET' &&
      request.mode === 'navigate' &&
      request.destination === 'document' &&
      !new URL(request.url).pathname.startsWith('/_')
    );
  }

  /**
   * «Нет связи» уже на экране и пробует снова: следующую страницу ждать дольше.
   * Иначе медленный сервер показывал бы её по кругу. Срок всё равно есть:
   * висящий запрос держал бы и замену worker.
   */
  wait(): void {
    this.patient = true;
  }

  answer(load: () => Promise<Response>): Promise<Response> {
    const { lost, sleep } = this.spec;
    // Через `then`: брошенное сразу — тот же отказ, что и отклонённое.
    const loaded = Promise.resolve()
      .then(load)
      .then(
        (response) => (AWAY.includes(response.status) ? lost() : response),
        lost,
      );
    const ms = this.patient ? PAGE_PATIENT_MS : PAGE_WAIT_MS;
    this.patient = false;
    return Promise.race([loaded, sleep(ms).then(lost)]);
  }
}
