import {
  type ActionOutcome,
  type AnyUiAppDef,
  type HelpSheet,
  type LocalOutcome,
  ScreenHelp,
} from 'dmg-ui';
import {
  type PageForm,
  PageFormModel,
  type PageFormSet,
  type PageFormSpec,
  type PageViewState,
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
import type { FormPress } from './region-frame.types';

export type { FormPress } from './region-frame.types';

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
  private readonly controls = new RegionControls(GESTURE_ACTIONS);
  private readonly freezer = new BodyFreeze();
  private readonly help: ScreenHelp;
  /** Набор форм последнего `next`: нажатия и исходы идут к ним. */
  private pages: PageFormSet = { forms: [] };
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
    if (page?.form === undefined) return undefined;
    const model = this.controls.form(page);
    return model.fields.length === 0 ? undefined : model;
  }

  /**
   * Нажатие «Отправить»: вид не даёт ввод — ничего; форма не готова — замечания
   * раскрыты, фокус на первом поле с замечанием (в шаговом режиме шаг идёт
   * к нему); готова — вход и ключ повтора, повторное нажатие даёт тот же ключ.
   */
  press(name: string): FormPress {
    const page = this.pageOf(name);
    if (page?.form === undefined || !page.available) return { kind: 'idle' };
    if (this.formOf(name) === undefined) return { kind: 'idle' };
    const sent = page.form.submit();
    if (sent.ok) return { kind: 'send', submission: sent.value };
    page.stepper?.toIssue();
    const field = this.formOf(name)?.fields.find(
      (each) => each.issues.length > 0,
    );
    return {
      kind: 'blocked',
      ...(field === undefined
        ? {}
        : { focus: ControlIds.fieldFocus(name, field.name) }),
    };
  }

  /** Исход действия — в форму: забыть, положить замечания или оставить как есть. */
  settle(name: string, outcome: ActionOutcome | LocalOutcome): void {
    const page = this.pageOf(name);
    if (page !== undefined) this.forms.settle(page, outcome);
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
    this.pages = this.forms.of(state);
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
