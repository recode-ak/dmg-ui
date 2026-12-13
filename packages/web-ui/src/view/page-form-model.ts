import { CoreErrors } from 'dmg-core';
import {
  type ActionEditing,
  type ActionField,
  type ActionOutcome,
  type AnyUiSetDef,
  InputForm,
  type InputSchema,
  type LocalOutcome,
  type Refusal,
  RefusalText,
  UiIds,
  type ViewAvailability,
} from 'dmg-ui';
import { FormStepper } from './form-stepper';
import { PAGE_FORM_LIMITS } from './page-form.const';
import type {
  PageForm,
  PageFormSet,
  PageFormSpec,
  PageLink,
} from './page-form.types';
import type { PageViewState } from './page-view-state.types';

const NONE: PageFormSet = { forms: [], links: [] };

/** Живая форма области, её шаги и снимок вида, по которому она построена. */
type Live = {
  readonly form: InputForm;
  stepper: FormStepper | undefined;
  /** `JSON` полей и режима правки: те же — форма не трогается, другие — `rebase`. */
  fields: string;
};

/** Голова формы: что берётся из Def и вида до создания живой формы. */
type PageHead = Pick<
  PageForm,
  'label' | 'description' | 'primary' | 'available' | 'reason' | 'confirm'
>;

/**
 * Модель формы области — стейтфул-потребитель ядра: на каждое действие или
 * локальное действие с полями держит живую `InputForm` по ключу адреса
 * области, вида и имени; пересчитывает по новым полям (`rebase`), забывает по
 * смене адреса и по исходу (`settle`). Подписи — из Def действий экрана в
 * наборе (свои и варианты вкладов мест, `UiSetDef.actionsOf`), доступность
 * и причина — из вида. Приведение ввода и замечания — ядра. Действия-ссылки
 * вида — не формы, а `links` с подписью из Def (D-UI-168).
 * @see ./page-form-model.test.ts
 * @see D-UI-168
 */
export class PageFormModel {
  private readonly set: AnyUiSetDef;
  private readonly ids: UiIds;
  private readonly requestIds: (() => string) | undefined;
  private readonly stepAfter: number;
  private readonly forms = new Map<string, Live>();
  /** Адрес области последнего готового вида: смена — все формы забыты. */
  private address: string | undefined;

  constructor(set: AnyUiSetDef, spec: PageFormSpec = {}) {
    this.set = set;
    this.ids = new UiIds(set);
    this.requestIds = spec.requestIds;
    this.stepAfter = spec.stepAfter ?? PAGE_FORM_LIMITS.stepAfter;
  }

  of(state: PageViewState): PageFormSet {
    if (state.status === 'empty') {
      this.forget();
      return NONE;
    }
    const view = state.view;
    if (state.status !== 'ready' || view === undefined) return NONE;
    const address = JSON.stringify(view.address);
    if (this.address !== address) {
      this.forget();
      this.address = address;
    }
    const def = this.ids.findScreen(view.screen);
    // Действия экрана в наборе: свои и варианты вкладов его мест.
    const entries = def === undefined ? undefined : this.set.actionsOf(def);
    const offline = state.stale === 'offline';
    // Пока показан ожидаемый итог, действия области ждут ответа (D-UI-84);
    // локальные — нет: они без ревизии и на сервер не идут.
    const expecting = state.expected === true;
    const zone = view.context.timeZone;
    // Действие-ссылка — не форма: клиент её не исполняет (D-UI-168).
    const actions = view.actions.filter((action) => action.link === undefined);
    const links = view.actions.flatMap((action): PageLink[] =>
      action.link === undefined
        ? []
        : [
            {
              name: action.name,
              label: entries?.[action.name]?.label ?? action.name,
              link: action.link,
            },
          ],
    );
    const forms: PageForm[] = [
      ...actions.map((action) => {
        const entry = entries?.[action.name];
        return this.page(
          address,
          'action',
          action.name,
          action.fields,
          zone,
          {
            label: entry?.label ?? action.name,
            description: entry?.description ?? '',
            primary: view.primary === action.name,
            ...this.availability(action.availability, offline || expecting),
            ...(action.confirm === undefined
              ? {}
              : { confirm: action.confirm }),
          },
          entry?.input,
          action.editing,
        );
      }),
      ...view.locals.map((local) => {
        const entry = def?.locals[local.name];
        return this.page(
          address,
          'local',
          local.name,
          local.fields,
          zone,
          {
            label: entry?.label ?? local.name,
            description: entry?.description ?? '',
            primary: false,
            ...this.availability(local.availability, offline),
          },
          entry?.input,
          undefined,
        );
      }),
    ];
    return { forms, links };
  }

  /**
   * Применить исход действия к форме (таблица политик в гайде
   * `channel-package.md`): исполненное и локальное изменение забывают форму,
   * отказ схемы и отказ поля ложатся замечаниями, конфликт входа — забывает,
   * конфликт версий и прочие — форма цела.
   */
  settle(page: PageForm, outcome: ActionOutcome | LocalOutcome): void {
    switch (outcome.kind) {
      case 'stayed':
      case 'moved':
      case 'exited':
      case 'changed':
        this.drop(page);
        return;
      case 'rejected':
        page.form?.reject({ issues: outcome.issues });
        page.stepper?.toIssue();
        return;
      case 'refused':
        this.refused(page, outcome.refusal);
        return;
      case 'unavailable':
      case 'stale':
      case 'confirm':
        return;
    }
  }

  /** Забыть все формы: пустая область и смена адреса начинают с чистых. */
  forget(): void {
    this.forms.clear();
    this.address = undefined;
  }

  private refused(page: PageForm, refusal: Refusal): void {
    // Данные перечитаны — форма доживёт до `rebase`; ключ черновика прежний.
    if (refusal.code === CoreErrors.VERSION_CONFLICT.code) return;
    // Запрос уже исполнен (другим входом или ранее): повторять его нечего.
    if (RefusalText.spent(refusal)) {
      this.drop(page);
      return;
    }
    if (refusal.field === undefined) return;
    page.form?.reject({ refusal });
    page.stepper?.toIssue();
  }

  /** Форма действия; схемы входа нет или полей нет — формы нет (дефект ловят правила графа). */
  private page(
    address: string,
    kind: PageForm['kind'],
    name: string,
    fields: readonly ActionField[],
    zone: string,
    head: PageHead,
    input: InputSchema | undefined,
    editing: ActionEditing | undefined,
  ): PageForm {
    const live =
      input === undefined || fields.length === 0
        ? undefined
        : this.live(address, kind, name, input, fields, editing, zone);
    return {
      kind,
      name,
      ...head,
      ...(live === undefined
        ? {}
        : {
            form: live.form,
            ...(live.stepper === undefined ? {} : { stepper: live.stepper }),
          }),
    };
  }

  /**
   * Живая форма по ключу адреса, вида, имени и зоны времени: пока ключ жив,
   * форма и степпер те же экземпляры. Поля вида изменились — `rebase`:
   * введённое цело, нетронутые берут свежие начальные.
   */
  private live(
    address: string,
    kind: PageForm['kind'],
    name: string,
    input: InputSchema,
    fields: readonly ActionField[],
    editing: ActionEditing | undefined,
    zone: string,
  ): Live {
    const key = `${address}|${kind}|${name}|${zone}`;
    const json = JSON.stringify({ fields, editing });
    const known = this.forms.get(key);
    if (known === undefined) {
      // Форма того же действия в прежней зоне больше не нужна: ключ её не найдёт.
      const stale = `${address}|${kind}|${name}|`;
      for (const other of this.forms.keys()) {
        if (other.startsWith(stale)) this.forms.delete(other);
      }
      const created: Live = {
        form: InputForm.of(input, {
          fields,
          ...(editing === undefined ? {} : { editing }),
          ...(this.requestIds === undefined
            ? {}
            : { requestIds: this.requestIds }),
          timeZone: zone,
        }),
        stepper: undefined,
        fields: json,
      };
      created.stepper = this.stepperOf(created.form, fields);
      this.forms.set(key, created);
      return created;
    }
    if (known.fields !== json) {
      known.form.rebase({
        fields,
        ...(editing === undefined ? {} : { editing }),
      });
      known.fields = json;
      known.stepper ??= this.stepperOf(known.form, fields);
      if (fields.length <= this.stepAfter) known.stepper = undefined;
    }
    return known;
  }

  /** Шаговый режим — от всех полей, включая скрытые: режим не мигает условным полем. */
  private stepperOf(
    form: InputForm,
    fields: readonly ActionField[],
  ): FormStepper | undefined {
    return fields.length > this.stepAfter ? FormStepper.of(form) : undefined;
  }

  /** Забыть живую форму страницы: следующая — новая, с новым ключом черновика. */
  private drop(page: PageForm): void {
    if (page.form === undefined) return;
    for (const [key, live] of this.forms) {
      if (live.form !== page.form) continue;
      this.forms.delete(key);
      return;
    }
  }

  /**
   * Доступность формы (D-UI-79, D-UI-98): вид решает, `offline` и ожидание
   * итога только гасят `available`. Причина — текст отключённого из вида;
   * у доступного её нет, своей причины канал не придумывает.
   */
  private availability(
    view: ViewAvailability,
    paused: boolean,
  ): Pick<PageForm, 'available' | 'reason'> {
    if (view.kind === 'disabled')
      return { available: false, reason: view.text };
    return { available: !paused };
  }
}
