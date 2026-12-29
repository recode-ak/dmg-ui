import type { ActionOutcome, AddressJson } from 'dmg-ui';
import type {
  ModulePage,
  ModuleRegion,
  ModuleSendOutcome,
  PageForm,
  PageRowButton,
  ViewSource,
} from 'dmg-ui/web-ui';

/** Область с тем, что помнит страница: что нажато и чей сейчас экран. */
export type SessionRegion = ModuleRegion & {
  /** Показан прежний экран, новый грузится: действия приглушены. */
  readonly past: boolean;
  /** Ключи нажатий, ждущих ответа (`ScreenSession.key`). */
  readonly busy: ReadonlySet<string>;
  /** Отличает область в `id` разметки: тот же экран может стоять дважды. */
  readonly scope: string;
};

/**
 * Память страницы модуля между показами вида: прежний экран на время
 * загрузки, нажатия без ответа и отклонённый вопрос. Одна на `ModulePage`.
 * @see ./screen-session.test.ts
 */
export class ScreenSession {
  private static readonly sessions = new WeakMap<ModulePage, ScreenSession>();

  static of(page: ModulePage): ScreenSession {
    let session = ScreenSession.sessions.get(page);
    if (session === undefined) {
      session = new ScreenSession(page);
      ScreenSession.sessions.set(page, session);
    }
    return session;
  }

  /** Ключ нажатия; набранное в форме в ключ не входит. */
  static key(
    address: AddressJson | undefined,
    name: string,
    input?: unknown,
  ): string {
    return JSON.stringify([address ?? null, name, input ?? null]);
  }

  private static made = 0;

  private readonly scope = `s${++ScreenSession.made}`;
  /** Последний вид с данными — пока грузится следующий. */
  private last: ModuleRegion | undefined;
  private readonly busy = new Set<string>();
  private declined = false;
  private value: SessionRegion;
  private readonly listeners = new Set<(value: SessionRegion) => void>();

  private constructor(private readonly page: ModulePage) {
    this.value = this.compose(page.source.get());
    page.source.subscribe(() => this.publish());
  }

  readonly source: ViewSource<SessionRegion> = {
    get: () => this.value,
    subscribe: (listener) => {
      this.listeners.add(listener);
      listener(this.value);
      return () => this.listeners.delete(listener);
    },
  };

  /**
   * `value` — значение отметки строки: у каждой строки своё нажатие, хотя
   * форма отметки одна.
   */
  send(form: PageForm, value?: string): Promise<ModuleSendOutcome | undefined> {
    return this.act(form.available, form.name, value, () =>
      this.page.send(form),
    );
  }

  press(button: PageRowButton): Promise<ActionOutcome | undefined> {
    return this.act(button.available, button.action, button.input, () =>
      this.page.press(button),
    );
  }

  confirm(): Promise<ActionOutcome | undefined> {
    const question = this.value.state.confirm;
    if (question === undefined) return Promise.resolve(undefined);
    return this.act(true, question.action, undefined, () =>
      this.page.confirm(),
    );
  }

  /**
   * «Проверить» (D-UI-248). Пока читается и на прежнем экране — ничего;
   * повтор, пока идёт чтение, гасит сама страница. Кнопка после проверки
   * остаётся, поэтому нажатие не занимает ключа.
   */
  async check(): Promise<{ readonly kind: 'changed' } | undefined> {
    const { past, state } = this.value;
    if (!state.check || past || state.refreshing) return undefined;
    await this.page.check();
    return { kind: 'changed' };
  }

  /**
   * «Отмена»: вопрос убран с экрана. Клиент держит его до ответа на следующее
   * действие, поэтому нажатие его не возвращает: виден только заданный заново.
   * Пока «Да» в пути, отменять нечего — действие исполняется: `false`, вопрос
   * на месте.
   */
  decline(): boolean {
    const { confirm, address } = this.value.state;
    if (
      confirm !== undefined &&
      this.busy.has(ScreenSession.key(address, confirm.action))
    ) {
      return false;
    }
    this.declined = true;
    this.publish();
    return true;
  }

  private async act<T extends { readonly kind: string } | undefined>(
    available: boolean,
    name: string,
    input: unknown,
    call: () => Promise<T>,
  ): Promise<T | undefined> {
    const { past, state } = this.value;
    const key = ScreenSession.key(state.address, name, input);
    if (!available || past || state.stale === 'offline' || this.busy.has(key)) {
      return undefined;
    }
    this.busy.add(key);
    this.publish();
    try {
      const outcome = await call();
      if (outcome?.kind === 'confirm') {
        this.declined = false;
      }
      return outcome;
    } finally {
      this.busy.delete(key);
      this.publish();
    }
  }

  private publish(): void {
    this.value = this.compose(this.page.source.get());
    for (const listener of this.listeners) listener(this.value);
  }

  private compose(region: ModuleRegion): SessionRegion {
    const { status, view } = region.state;
    if (status === 'empty' || status === 'refused') this.last = undefined;
    else if (view !== undefined) this.last = region;
    const past = status === 'loading' && view === undefined && !!this.last;
    const shown = past && this.last !== undefined ? this.last : region;
    const { confirm, ...state } = shown.state;
    if (confirm === undefined) this.declined = false;
    return {
      state: this.declined || confirm === undefined ? state : shown.state,
      forms: shown.forms,
      past,
      busy: new Set(this.busy),
      scope: this.scope,
    };
  }
}
