import { LEAVE_KEY_PREFIX, LEAVE_PATHS } from './leave-paths.const';
import { WHO_TIMEOUT_MS, type WhoAmI } from './who-am-i';

/**
 * Приставка ключа отметки; дальше — `uuid` вышедшего. Ключ у каждого свой:
 * выход следующего человека не стирает отметку прежнего.
 */
const PREFIX = `${LEAVE_KEY_PREFIX}left:`;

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
    this.stored((storage) => storage.setItem(PREFIX + uuid, '1'));
  }

  /** Стоит ли отметка этого человека. */
  has(uuid: string): boolean {
    const found = this.stored((storage) => storage.getItem(PREFIX + uuid));
    return found !== undefined && found !== null;
  }

  /** `/_me` при запуске назвал вышедшего: он вошёл снова, снята только своя. */
  seen(me: WhoAmI): void {
    if (me.kind !== 'answer' || me.who !== 'user') return;
    const { uuid } = me;
    if (uuid === undefined) return;
    this.stored((storage) => storage.removeItem(PREFIX + uuid));
  }

  /**
   * Звать `check`, когда отметки изменили в другой вкладке и когда на вкладку
   * вернулись: замороженная событие `storage` могла пропустить.
   */
  watch(check: () => void): void {
    this.browser.addEventListener('storage', ({ key }) => {
      if (key?.startsWith(PREFIX)) check();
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

/** Записка «выхожу» этой вкладки: кто начал выход и не дождался ответа. */
const NOTE = `${LEAVE_KEY_PREFIX}leaving`;

export type LeaveNoteBrowser = {
  readonly sessionStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
};

/**
 * Пишется до запроса: ответ может пропасть, а сервер — уже выпустить. Следующий
 * запуск вкладки сверяет её с `/_me`. Хранилище бросает — записки нет.
 * @see ./leave-mark.test.ts
 */
export class LeaveNote {
  constructor(private readonly browser: LeaveNoteBrowser) {}

  set(uuid: string): void {
    this.stored((storage) => storage.setItem(NOTE, uuid));
  }

  clear(): void {
    this.stored((storage) => storage.removeItem(NOTE));
  }

  /**
   * Тот же человек — выход не состоялся. Гость, никого или другой —
   * состоялся: `left` с вышедшим. Ответа нет — записка остаётся.
   */
  settle(me: WhoAmI, left: (uuid: string) => void): void {
    if (me.kind !== 'answer') return;
    const uuid = this.stored((storage) => storage.getItem(NOTE));
    if (uuid === undefined || uuid === null) return;
    if (me.who !== 'user' || me.uuid !== uuid) left(uuid);
    this.clear();
  }

  private stored<T>(
    run: (storage: LeaveNoteBrowser['sessionStorage']) => T,
  ): T | undefined {
    try {
      return run(this.browser.sessionStorage);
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
  readonly note: Pick<LeaveNote, 'set' | 'clear'>;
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
  if (spec.person !== undefined) spec.note.set(spec.person);
  let accepted = false;
  try {
    const response = await spec.fetch(LEAVE_PATHS.leave, {
      method: 'POST',
      // Сервер отвечает переходом: идти по нему незачем, cookie уже стёрта, а
      // сбой следующей страницы выдал бы выход за несостоявшийся.
      redirect: 'manual',
      // Уход со страницы запрос не оборвёт.
      keepalive: true,
      // Без срока зависший запрос оставил бы нажатие без ответа.
      signal: AbortSignal.timeout(WHO_TIMEOUT_MS),
    });
    accepted = response.ok || response.type === 'opaqueredirect';
  } catch {}
  if (!accepted) return spec.submit();
  spec.note.clear();
  if (spec.person !== undefined) spec.mark.set(spec.person);
  spec.left();
};
