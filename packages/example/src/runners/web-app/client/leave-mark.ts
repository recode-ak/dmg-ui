import { WEB_PATHS } from '../../web/common/web.const';
import { WHO_TIMEOUT_MS, type WhoAmI } from './who-am-i';

/** Ключ отметки; значение — `uuid` вышедшего. */
const KEY = 'example-web-app:left';

export type LeaveMarkBrowser = {
  readonly localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  addEventListener(
    type: 'storage',
    handler: (event: { readonly key: string | null }) => void,
  ): void;
  readonly document: {
    addEventListener(type: 'visibilitychange', handler: () => void): void;
  };
};

/**
 * Отметка выхода: по ней соседние вкладки узнают, что человек вышел сам, а не
 * вход истёк. Хранилище недоступно или бросает — отметки нет, ошибки тоже.
 * @see ./leave-mark.test.ts
 */
export class LeaveMark {
  constructor(private readonly browser: LeaveMarkBrowser) {}

  set(uuid: string): void {
    this.stored((storage) => storage.setItem(KEY, uuid));
  }

  read(): string | undefined {
    return this.stored((storage) => storage.getItem(KEY)) ?? undefined;
  }

  clear(): void {
    this.stored((storage) => storage.removeItem(KEY));
  }

  /** `/_me` при запуске назвал вышедшего: он вошёл снова. */
  seen(me: WhoAmI): void {
    if (me.kind !== 'answer' || me.who !== 'user') return;
    if (me.uuid === this.read()) this.clear();
  }

  /**
   * Звать `check`, когда отметку изменили в другой вкладке и когда на вкладку
   * вернулись: замороженная событие `storage` могла пропустить.
   */
  watch(check: () => void): void {
    this.browser.addEventListener('storage', ({ key }) => {
      if (key === KEY) check();
    });
    this.browser.document.addEventListener('visibilitychange', check);
  }

  private stored<T>(
    run: (storage: LeaveMarkBrowser['localStorage']) => T,
  ): T | undefined {
    try {
      return run(this.browser.localStorage);
    } catch {
      return undefined;
    }
  }
}

export type SendLeaveSpec = {
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** Отправить форму как есть: дальше ведёт браузер, и неудачу видно. */
  submit(): void;
  readonly mark: Pick<LeaveMark, 'set'>;
  /** Кто выходит; нет — отмечать некого. */
  readonly person: string | undefined;
  /** Уход своей вкладки. */
  left(): void;
};

/**
 * «Выйти»: отметка только после ответа сервера. Раньше него соседняя вкладка
 * перезагрузилась бы с ещё живой cookie, вошла тем же человеком и сняла отметку.
 * @see ./web-app-client-front.test.ts
 */
export const sendLeave = async (spec: SendLeaveSpec): Promise<void> => {
  let accepted = false;
  try {
    const response = await spec.fetch(WEB_PATHS.leave, {
      method: 'POST',
      // Уход со страницы запрос не оборвёт.
      keepalive: true,
      // Без срока зависший запрос оставил бы нажатие без ответа.
      signal: AbortSignal.timeout(WHO_TIMEOUT_MS),
    });
    accepted = response.ok;
  } catch {}
  if (!accepted) return spec.submit();
  if (spec.person !== undefined) spec.mark.set(spec.person);
  spec.left();
};
