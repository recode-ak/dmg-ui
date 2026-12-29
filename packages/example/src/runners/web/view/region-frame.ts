import {
  type ActionOutcome,
  type AnyUiAppDef,
  type HelpSheet,
  type LocalOutcome,
  ScreenHelp,
} from 'dmg-ui';
import {
  type ModuleRegion,
  type PageForm,
  PageFormModel,
  type PageFormSet,
  type PageFormSpec,
  type PageViewState,
  type ViewSource,
} from 'dmg-ui/web-ui';
import { ControlIds } from '../../../frontend/web-kit/control-ids';
import { HelpLines } from '../../../frontend/web-kit/help-lines';
import { RegionControls } from '../../../frontend/web-kit/region-controls';
import type {
  FormModel,
  RegionMark,
  RegionModel,
  ScreenBody,
} from '../../../frontend/web-kit/region-model.types';
import {
  GESTURE_ACTIONS,
  MARK_TEXTS,
} from '../../../frontend/web-kit/view-texts.const';
import { ExamplePagesUiAppDef } from '../example-pages.ui-app';
import { exampleWebViews } from '../example-web-views';
import { BodyFreeze } from './body-freeze';
import type { FormPress, FormSettled } from './region-frame.types';

export type { FormPress, FormSettled } from './region-frame.types';

/** Прежний показ: тело, ревизия и лист справки того же вида. */
type Shown = {
  readonly body: ScreenBody;
  readonly revision: number | undefined;
  readonly sheet: HelpSheet;
};

/**
 * Кадр одной области: из состояния области — её модель. Хранит последнее
 * тело готового вида, чтобы при переходе держать прежний показ: приглушённый,
 * без управления, с пометкой «Загрузка…». Пустая область и отказ прежний
 * показ сбрасывают. Справка — тоже решение кадра: лист по виду (`ScreenHelp`),
 * «открыта или закрыта» помнит кадр: открытая остаётся при перерисовке того же
 * экрана и закрывается при смене экрана. Чистый: ни DOM, ни среды.
 */
export class RegionFrame {
  private readonly views = exampleWebViews();
  private readonly forms: PageFormModel;
  /** Состояние последнего `next` — область, над которой стоит источник форм. */
  private state: PageViewState = {
    status: 'empty',
    refreshing: false,
    issues: [],
  };
  private readonly source: ViewSource<ModuleRegion>;
  private readonly controls = new RegionControls(GESTURE_ACTIONS);
  private readonly freezer = new BodyFreeze();
  private readonly help: ScreenHelp;
  /** Набор форм последнего `next`: нажатия и исходы идут к ним. */
  private pages: PageFormSet = { forms: [], links: [], rows: [] };
  private held: Shown | undefined;
  private helpOpen = false;
  /** Экран, для которого справка открывалась или показана последний раз. */
  private helpScreen: string | undefined;
  /** Экран, для которого начальный фокус уже решён. */
  private focusScreen: string | undefined;

  /**
   * `app` — приложение, по которому строится справка (то же, что получил
   * `PageClient`), или готовый `ScreenHelp`; по умолчанию — учебное. `spec` —
   * условия модели формы (порог шагового режима, ключи черновиков).
   */
  constructor(
    app: AnyUiAppDef | ScreenHelp = ExamplePagesUiAppDef,
    spec?: PageFormSpec,
  ) {
    this.help = app instanceof ScreenHelp ? app : new ScreenHelp(app);
    this.forms = new PageFormModel(this.views.set, spec);
    // Состояния кадру отдаёт оболочка через `next`, а не подписка: источник
    // читает последнее по `get()`.
    this.source = this.forms.source({
      get: () => this.state,
      subscribe: (listener) => {
        listener(this.state);
        return () => {};
      },
    });
  }

  /** Форма области по имени действия из последнего кадра. */
  pageOf(name: string): PageForm | undefined {
    return this.pages.forms.find((page) => page.name === name);
  }

  /**
   * Модель формы по живому состоянию; формы или показанных полей нет —
   * `undefined`.
   */
  formOf(name: string): FormModel | undefined {
    const page = this.pageOf(name);
    if (page === undefined) return undefined;
    const model = this.modelOf(page);
    return model === undefined || model.fields.length === 0 ? undefined : model;
  }

  /**
   * Нажатие «Отправить»: вид не даёт ввод — ничего; форма не готова — замечания
   * раскрыты, фокус на первом поле с замечанием (в шаговом режиме шаг идёт
   * к нему); готова — вход, ключ повтора и форма, к которой ляжет исход.
   */
  press(name: string): FormPress {
    const page = this.pageOf(name);
    if (page?.form === undefined || !page.available) return { kind: 'idle' };
    if (this.formOf(name) === undefined) return { kind: 'idle' };
    const sent = page.form.submit();
    if (sent.ok) return { kind: 'send', submission: sent.value, page };
    page.stepper?.toIssue();
    const focus = this.issueFocus(page);
    return { kind: 'blocked', ...(focus === undefined ? {} : { focus }) };
  }

  /**
   * Исход действия — в форму этого экземпляра: забыть, положить замечания или
   * оставить как есть. Исход формы, которой в области уже нет (смена адреса за
   * время ответа), не применяется. Ответ с ключом — куда оболочке поставить
   * фокус и что обновить: форма забыта или у неё замечания.
   */
  settle(page: PageForm, outcome: ActionOutcome | LocalOutcome): FormSettled {
    if (!this.current(page)) return { kind: 'kept' };
    this.forms.settle(page, outcome);
    switch (outcome.kind) {
      case 'stayed':
      case 'moved':
      case 'exited':
      case 'changed': {
        const focus = this.firstFieldOf(page);
        return { kind: 'forgotten', ...(focus === undefined ? {} : { focus }) };
      }
      case 'rejected':
      case 'refused': {
        const focus = this.issueFocus(page);
        return focus === undefined
          ? { kind: 'kept' }
          : { kind: 'issues', focus };
      }
      default:
        return { kind: 'kept' };
    }
  }

  /**
   * Ключ первого поля формы: первый шаг в шаговом режиме, иначе первое
   * показанное.
   */
  private firstFieldOf(page: PageForm): string | undefined {
    const stepping = page.stepper?.chips()[0]?.name;
    const name = stepping ?? this.modelOf(page)?.fields[0]?.name;
    return name === undefined
      ? undefined
      : ControlIds.fieldFocus(page.name, name);
  }

  /**
   * Та же ли форма сейчас в области: кадр между нажатием и ответом мог
   * смениться, но форма того же адреса — тот же живой экземпляр. Смена адреса
   * старую забывает — исход к ней не идёт.
   */
  private current(page: PageForm): boolean {
    return this.pageOf(page.name)?.form === page.form;
  }

  /** Ключ поля с первым замечанием формы; замечаний нет — ключа нет. */
  private issueFocus(page: PageForm): string | undefined {
    const field = this.modelOf(page)?.fields.find(
      (each) => each.issues.length > 0,
    );
    return field === undefined
      ? undefined
      : ControlIds.fieldFocus(page.name, field.name);
  }

  /** Модель живой формы по последнему её состоянию; формы нет — нет. */
  private modelOf(page: PageForm): FormModel | undefined {
    return page.form === undefined ? undefined : this.controls.form(page);
  }

  /**
   * Открыть справку области или закрыть. Показанной справки нет (пустая
   * область, отказ, первая загрузка) — ничего: открывать нечего.
   */
  toggleHelp(): void {
    if (this.held === undefined) return;
    this.helpOpen = !this.helpOpen;
  }

  next(state: PageViewState): RegionModel {
    const screen = RegionFrame.screenOf(state);
    this.state = state;
    this.pages = this.source.get().forms;
    const shown = this.shown(state, this.pages);
    const busy =
      state.stale === 'offline' ||
      state.expected === true ||
      (state.status === 'loading' && shown !== undefined);
    return {
      status: state.status,
      ...(screen === undefined ? {} : { screen }),
      title: screen === undefined ? '' : this.titleOf(screen),
      marks: RegionFrame.marks(state),
      busy,
      ...(state.note === undefined ? {} : { note: state.note }),
      ...(state.confirm === undefined ? {} : { confirm: state.confirm }),
      retry: state.status === 'refused',
      ...(state.status === 'refused' && state.view?.refusal !== undefined
        ? { refusal: state.view.refusal.text }
        : {}),
      ...(shown?.revision === undefined ? {} : { revision: shown.revision }),
      ...(shown === undefined
        ? {}
        : {
            body: busy ? this.freezer.freeze(shown.body) : shown.body,
            help: HelpLines.of(shown.sheet, this.helpOpen),
          }),
      ...this.focusOf(state, busy, shown),
    };
  }

  /**
   * Начальный фокус нового экрана: решается один раз на первом готовом
   * неприглушённом кадре — первое поле доступной основной формы или ничего.
   * Пустая область и отказ сбрасывают решённое: экран снова получит фокус.
   */
  private focusOf(
    state: PageViewState,
    busy: boolean,
    shown: Shown | undefined,
  ): { readonly focus?: string } {
    if (state.status !== 'ready' && state.status !== 'loading') {
      this.focusScreen = undefined;
      return {};
    }
    const screen = state.view?.screen;
    if (state.status === 'loading' || busy || shown === undefined) return {};
    if (screen === this.focusScreen) return {};
    this.focusScreen = screen;
    const body = shown.body;
    const forms =
      body.kind === 'list' || body.kind === 'card' ? body.forms : [];
    const form = forms.find((each) => each.primary && each.available);
    const field = form?.fields[0];
    return form === undefined || field === undefined
      ? {}
      : { focus: ControlIds.fieldFocus(form.name, field.name) };
  }

  /** Тело и ревизия для показа; обновляет прежний показ по статусу. */
  private shown(state: PageViewState, forms: PageFormSet): Shown | undefined {
    const view = state.view;
    if (state.status === 'ready' && view !== undefined) {
      const screen = this.views.findScreen(view.screen);
      this.held =
        screen === undefined
          ? undefined
          : {
              body: screen.body(view, this.controls.of(forms)),
              revision: view.revision,
              sheet: this.help.of(view),
            };
      this.keepHelp(this.held === undefined ? undefined : view.screen);
      return this.held;
    }
    if (state.status === 'loading') return this.held;
    this.held = undefined;
    this.keepHelp(undefined);
    return undefined;
  }

  /** Справка открыта только на том экране, где её открыли: смена экрана закрывает. */
  private keepHelp(screen: string | undefined): void {
    if (screen !== this.helpScreen) this.helpOpen = false;
    this.helpScreen = screen;
  }

  /** Экран области: готовый вид — по виду, загрузка — по адресу цели. */
  private static screenOf(state: PageViewState): string | undefined {
    return state.status === 'loading'
      ? state.address?.screen
      : state.view?.screen;
  }

  private titleOf(screen: string): string {
    return this.views.findScreen(screen)?.def.label ?? '';
  }

  private static marks(state: PageViewState): RegionMark[] {
    const marks: RegionMark[] = [];
    if (state.stale === 'offline') marks.push(MARK_TEXTS.offline);
    if (state.expected === true) marks.push(MARK_TEXTS.expecting);
    if (state.refreshing) marks.push(MARK_TEXTS.refreshing);
    if (state.status === 'loading') marks.push(MARK_TEXTS.loading);
    return marks;
  }
}
