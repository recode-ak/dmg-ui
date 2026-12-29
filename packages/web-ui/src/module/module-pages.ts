import type { ActionOutcome, AnyUiModuleDef, AnyUiSetDef } from 'dmg-ui';
import type { PageClient } from '../client/page-client';
import type { PageRegionName } from '../client/page-client.types';
import type {
  PageForm,
  PageFormSpec,
  PageRowButton,
} from '../view/page-form.types';
import { PageFormModel } from '../view/page-form-model';
import { PageFormSent } from '../view/page-form-sent';
import type { PageViewState } from '../view/page-view-state.types';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import type {
  ModuleGiven,
  ModulePage,
  ModuleRegion,
  ModuleSendOutcome,
} from './module.types';

/** Набор модуля — по нему строятся формы — и условия модели формы. */
export type ModulePagesSpec = PageFormSpec & {
  readonly set: AnyUiSetDef;
  /** Бросок слушателя источника модуля. */
  faults(error: unknown): void;
};

/** Что модуль видит вместо экрана другого модуля: пустую область. */
const FOREIGN: PageViewState = {
  status: 'empty',
  refreshing: false,
  issues: [],
};

/** Из какого вида отданы форма или кнопка. */
type Origin = { readonly address: string; readonly revision: number };

/** Одна область глазами одного модуля. */
class RegionPage {
  private readonly forms: PageFormModel;
  private readonly cell: ViewCell<ModuleRegion>;
  private readonly faults: (error: unknown) => void;
  private readonly values: ViewSource<ModuleRegion>;
  /** Идёт `submit` формы: ядро меняет её дважды, наружу — один раз. */
  private held = false;
  /** Вид каждой отданной формы и кнопки: чужой вид действие не получит. */
  private readonly origins = new WeakMap<PageForm | PageRowButton, Origin>();

  constructor(
    private readonly client: PageClient,
    private readonly module: AnyUiModuleDef,
    private readonly region: PageRegionName,
    spec: ModulePagesSpec,
  ) {
    this.forms = new PageFormModel(spec.set, spec);
    const source = client.source(region);
    this.faults = (error) => spec.faults(error);
    this.values = this.forms.source({
      get: () => this.own(source.get()),
      subscribe: (listener) =>
        source.subscribe((state) => listener(this.own(state))),
    });
    this.cell = new ViewCell(this.remembered(this.values.get()), this.faults);
    this.values.subscribe((value) => {
      if (!this.held) this.show(value);
    });
  }

  readonly page: ModulePage = {
    source: {
      get: () => this.cell.get(),
      subscribe: (listener) => this.cell.subscribe(listener),
    },
    send: (form) => this.send(form),
    press: (button) => this.press(button),
    confirm: () => this.confirm(),
    decline: () => this.decline(),
    check: () => this.check(),
    open: (address) => this.client.openLink(address),
    close: () => {
      if (this.region === 'main') return;
      if (this.foreign(this.client.source(this.region).get())) return;
      this.client.close(this.region);
    },
  };

  private async send(form: PageForm): Promise<ModuleSendOutcome | undefined> {
    const revision = this.revision();
    if (revision === undefined || !this.given(form)) return undefined;
    if (this.origin(form) === undefined) return { kind: 'stale', revision };
    const submission = this.submit(form);
    if (submission !== undefined && !submission.ok) {
      return { kind: 'incomplete' };
    }
    const value = submission?.value;
    // Набранное в миг отправки: дописанное до ответа исход не заберёт.
    const sent = form.form?.toJSON();
    const outcome = await this.guard(async () =>
      form.kind === 'local'
        ? this.client.local(this.region, form.name, value?.input ?? {})
        : this.client.submit(
            this.region,
            form.name,
            value?.input ?? {},
            revision,
            value === undefined
              ? undefined
              : {
                  requestId: value.requestId,
                  ...(value.expectedVersion === undefined
                    ? {}
                    : { expectedVersion: value.expectedVersion }),
                },
          ),
    );
    if (outcome !== undefined) {
      // Перед самым `settle`: у каждой отправки — своё набранное.
      if (form.form !== undefined && sent !== undefined) {
        PageFormSent.remember(form.form, sent);
      }
      this.forms.settle(form, outcome);
    }
    return outcome;
  }

  private submit(form: PageForm) {
    this.held = true;
    try {
      const submission = form.form?.submit();
      // Замечание может быть не на текущем шаге — человек должен его увидеть.
      if (submission !== undefined && !submission.ok) form.stepper?.toIssue();
      return submission;
    } finally {
      this.held = false;
      this.show(this.values.get());
    }
  }

  private async press(
    button: PageRowButton,
  ): Promise<ActionOutcome | undefined> {
    const revision = this.revision();
    if (revision === undefined || !this.given(button)) return undefined;
    const origin = this.origin(button);
    if (origin === undefined) return { kind: 'stale', revision };
    return this.guard(() =>
      this.client.submitInput(
        this.region,
        button.action,
        button.input,
        origin.revision,
      ),
    );
  }

  private show(value: ModuleRegion): void {
    // До оповещения: слушатель может отправить форму сразу.
    this.cell.set(this.remembered(value));
  }

  private remembered(value: ModuleRegion): ModuleRegion {
    const { view } = value.state;
    if (view === undefined) return value;
    const origin = {
      address: JSON.stringify(view.address),
      revision: view.revision,
    };
    const { forms, rows } = value.forms;
    const buttons = rows.flatMap((block) => block.rows).flat();
    for (const item of [...forms, ...buttons]) {
      this.origins.set(item, origin);
    }
    return value;
  }

  /**
   * Форма или кнопка отданы этой страницей. Нет — модуль передал копию или
   * собрал сам: молчать нельзя, кнопка выглядела бы неработающей.
   */
  private given(item: PageForm | PageRowButton): boolean {
    if (this.origins.has(item)) return true;
    this.faults(
      new Error(
        'ModulePage: форму и кнопку из `source` передают как есть — эту страница не отдавала (копия или собрана модулем)',
      ),
    );
    return false;
  }

  /** Вид формы или кнопки, если его адрес — нынешний. */
  private origin(item: PageForm | PageRowButton): Origin | undefined {
    const origin = this.origins.get(item);
    const address = JSON.stringify(this.cell.get().state.view?.address);
    return origin?.address === address ? origin : undefined;
  }

  /** Отказ клиента — в `faults`: у вида его ловить некому. */
  private async guard<T>(call: () => Promise<T>): Promise<T | undefined> {
    try {
      return await call();
    } catch (error) {
      this.faults(error);
      return undefined;
    }
  }

  /** «Да»: исход получает только форма, чей ключ запроса ушёл с вопросом. */
  private async confirm(): Promise<ActionOutcome | undefined> {
    if (this.revision() === undefined) return undefined;
    const { state, forms } = this.cell.get();
    const requestId = state.confirm && PageFormSent.askedBy(state.confirm);
    const form =
      requestId === undefined
        ? undefined
        : forms.forms.find((f) => f.form?.toJSON().requestId === requestId);
    const outcome = await this.guard(() => this.client.confirm(this.region));
    if (form !== undefined && outcome !== undefined) {
      this.forms.settle(form, outcome);
    }
    return outcome;
  }

  /** «Отмена»: вопрос снимает клиент; чужой области не касается. */
  private decline(): boolean {
    return this.revision() === undefined || this.client.decline(this.region);
  }

  /**
   * «Проверить»: область своего модуля; чужую не читает. Пустая с `check`
   * ничья по виду — клиент откроет в ней последний адрес.
   */
  private async check(): Promise<void> {
    const { state } = this.cell.get();
    const gone = state.status === 'empty' && state.check;
    if (this.revision() === undefined && !gone) return;
    await this.guard(() => this.client.check(this.region));
  }

  /** Ревизия показанного вида своего модуля; чужая или пустая область — `undefined`. */
  private revision(): number | undefined {
    const { state } = this.cell.get();
    return state.view?.revision;
  }

  /** Состояние области — экран другого модуля. */
  private foreign(state: PageViewState): boolean {
    // `id` экрана — `<набор>/<модуль>/<экран>`.
    const screen = state.address?.screen;
    return screen !== undefined && screen.split('/')[1] !== this.module.name;
  }

  private own(state: PageViewState): PageViewState {
    return this.foreign(state) ? FOREIGN : state;
  }
}

/**
 * Модуль → `PageClient`: по странице на область. Чужих экранов модуль не
 * видит. Страницу берут по данному модулю: эти модули живут в областях, а не
 * в местах на чужом экране.
 * @see ./module-pages.test.ts
 */
export class ModulePages {
  private readonly pages = new Map<PageRegionName, ModulePage>();

  constructor(
    private readonly client: PageClient,
    private readonly module: AnyUiModuleDef,
    private readonly spec: ModulePagesSpec,
  ) {}

  of(given: ModuleGiven): ModulePage {
    if (given.at.kind !== 'page') {
      throw new Error('Модуль показывается только в области страницы');
    }
    const { region } = given.at;
    let page = this.pages.get(region);
    if (page === undefined) {
      page = new RegionPage(this.client, this.module, region, this.spec).page;
      this.pages.set(region, page);
    }
    return page;
  }
}
