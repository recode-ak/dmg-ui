import type { ActionOutcome, AnyUiModuleDef, AnyUiSetDef } from 'dmg-ui';
import type { PageClient } from '../client/page-client';
import type { PageRegionName } from '../client/page-client.types';
import type { PageForm, PageFormSpec } from '../view/page-form.types';
import { PageFormModel } from '../view/page-form-model';
import type { PageViewState } from '../view/page-view-state.types';
import { ViewCell } from '../view/view-cell';
import type { ModulePage, ModuleRegion } from './module.types';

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

/** Одна область глазами одного модуля. */
class RegionPage {
  private readonly forms: PageFormModel;
  private readonly cell: ViewCell<ModuleRegion>;

  constructor(
    private readonly client: PageClient,
    private readonly module: AnyUiModuleDef,
    private readonly region: PageRegionName,
    spec: ModulePagesSpec,
  ) {
    this.forms = new PageFormModel(spec.set, spec);
    const source = client.source(region);
    const own = this.forms.source({
      get: () => this.own(source.get()),
      subscribe: (listener) =>
        source.subscribe((state) => listener(this.own(state))),
    });
    this.cell = new ViewCell(own.get(), (error) => spec.faults(error));
    own.subscribe((value) => this.cell.set(value));
  }

  readonly page: ModulePage = {
    source: {
      get: () => this.cell.get(),
      subscribe: (listener) => this.cell.subscribe(listener),
    },
    send: (form) => this.send(form),
    press: async (button) => {
      const revision = this.revision();
      if (revision === undefined) return undefined;
      return this.client.submitInput(
        this.region,
        button.action,
        button.input,
        revision,
      );
    },
    confirm: () => this.confirm(),
    open: (address) => this.client.openLink(address),
    close: () => {
      if (this.region === 'main') return;
      if (this.foreign(this.client.source(this.region).get())) return;
      this.client.close(this.region);
    },
  };

  private async send(form: PageForm) {
    const revision = this.revision();
    if (revision === undefined) return undefined;
    const submission = form.form?.submit();
    if (submission !== undefined && !submission.ok) return undefined;
    const value = submission?.value;
    const outcome =
      form.kind === 'local'
        ? await this.client.local(this.region, form.name, value?.input ?? {})
        : await this.client.submit(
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
          );
    this.forms.settle(form, outcome);
    return outcome;
  }

  /** «Да»: исход получает форма действия, взятая до ответа. */
  private async confirm(): Promise<ActionOutcome | undefined> {
    if (this.revision() === undefined) return undefined;
    const { state, forms } = this.cell.get();
    const form = forms.forms.find(({ name }) => name === state.confirm?.action);
    const outcome = await this.client.confirm(this.region);
    if (form !== undefined && outcome !== undefined) {
      this.forms.settle(form, outcome);
    }
    return outcome;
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
 * видит; одно состояние области — один набор форм.
 * @see ./module-pages.test.ts
 */
export class ModulePages {
  private readonly pages = new Map<PageRegionName, ModulePage>();

  constructor(
    private readonly client: PageClient,
    private readonly module: AnyUiModuleDef,
    private readonly spec: ModulePagesSpec,
  ) {}

  at(region: PageRegionName): ModulePage {
    let page = this.pages.get(region);
    if (page === undefined) {
      page = new RegionPage(this.client, this.module, region, this.spec).page;
      this.pages.set(region, page);
    }
    return page;
  }
}
