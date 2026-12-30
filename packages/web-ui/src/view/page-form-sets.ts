import { CoreErrors } from 'dmg-core';
import {
  type ActionEditing,
  type ActionField,
  type ActionOutcome,
  type AnyUiSetDef,
  type FormJson,
  InputForm,
  type InputSchema,
  type LocalOutcome,
  type Refusal,
  RefusalText,
  UiIds,
} from 'dmg-ui';
import { FormStepper } from './form-stepper';
import { PageAvailability } from './page-availability';
import { PAGE_FORM_LIMITS } from './page-form.const';
import type {
  PageForm,
  PageFormSet,
  PageFormSpec,
  PageLink,
} from './page-form.types';
import { PageFormDrafts } from './page-form-drafts';
import { PageFormSent } from './page-form-sent';
import { PageRowBlocks } from './page-row-blocks';
import type { PageViewState } from './page-view-state.types';

const NONE: PageFormSet = { forms: [], links: [], rows: [] };

/** Живая форма области, её шаги и снимок вида, по которому она построена. */
type Live = {
  /** Сменяется только там, где секрет надо ввести заново (`renew`). */
  form: InputForm;
  /** Схема входа и условия формы — поднять её заново из `toJSON()`. */
  readonly input: InputSchema;
  readonly spec: { readonly timeZone: string };
  stepper: FormStepper | undefined;
  /** `JSON` полей и режима правки: те же — форма не трогается, другие — `rebase`. */
  fields: string;
  /** Снять наблюдение за формой и запись черновика — когда она забыта. */
  stop: (() => void) | undefined;
  /** Ключ разметки формы, получившей новый ключ запроса на месте. */
  alias?: { readonly requestId: string; readonly key: string };
};

/** Где черновик живой формы и по какой схеме его писать. */
type Draft = { readonly key: string; readonly input: InputSchema };

/** Наблюдение за живой формой с создания и до забытия; ответ — отписка. */
type Watch = (form: InputForm) => () => void;

/**
 * Что сделать с формами отправки по её исходу: `done` — запрос исполнен
 * сейчас, остаётся дописанное после отправки; `spent` — исполнен раньше,
 * повторять нечего; `unsent` — этот вход сервер не взял, набранное остаётся.
 */
type Fate = 'done' | 'spent' | 'unsent';

/** Голова формы: что берётся из Def и вида до создания живой формы. */
type PageHead = Pick<
  PageForm,
  | 'label'
  | 'description'
  | 'primary'
  | 'available'
  | 'reason'
  | 'confirm'
  | 'row'
>;

/**
 * Набор форм вида области — внутренняя половина `PageFormModel`: `of` меняет
 * живые формы, поэтому из отрисовки не зовётся и наружу не выходит. На каждое действие или
 * локальное действие с полями держит живую `InputForm` по ключу адреса
 * области, вида и имени; пересчитывает по новым полям (`rebase`), забывает по
 * смене адреса и по исходу (`settle`). Подписи — из Def действий экрана в
 * наборе (свои и варианты вкладов мест, `UiSetDef.actionsOf`), доступность
 * и причина — из вида. Приведение ввода и замечания — ядра. Действия-ссылки
 * вида — не формы, а `links` с подписью из Def (D-UI-168). Действия строки —
 * ещё и блоки строк `rows` (`PageRowBlocks`): у строки кнопки всех действий
 * её списка; их формы остаются с признаком `row`.
 * @see ./page-form-sets.test.ts
 * @see D-UI-168
 */
export class PageFormSets {
  private readonly set: AnyUiSetDef;
  private readonly ids: UiIds;
  private readonly requestIds: (() => string) | undefined;
  private readonly stepAfter: number;
  private readonly forms = new Map<string, Live>();
  /** Адрес области последнего готового вида: смена — все формы забыты. */
  private address: string | undefined;
  private readonly drafts: PageFormDrafts | undefined;
  /** Помнится и у забытой формы: исход приходит после смены вида. */
  private readonly drafted = new WeakMap<InputForm, Draft>();
  /** Чьи живые формы: сменился человек — они не его. */
  private owner: string | undefined;

  constructor(
    set: AnyUiSetDef,
    spec: PageFormSpec = {},
    private readonly watch?: Watch,
  ) {
    this.set = set;
    this.ids = new UiIds(set);
    this.requestIds = spec.requestIds;
    this.stepAfter = spec.stepAfter ?? PAGE_FORM_LIMITS.stepAfter;
    this.drafts =
      spec.drafts === undefined ? undefined : new PageFormDrafts(spec.drafts);
  }

  of(state: PageViewState): PageFormSet {
    if (state.status === 'empty') {
      this.forget();
      return NONE;
    }
    const view = state.view;
    if (state.status !== 'ready' || view === undefined) {
      this.release(state);
      return NONE;
    }
    const address = JSON.stringify(view.address);
    const owner = this.drafts?.owner();
    if (this.address !== address || this.owner !== owner) {
      this.owner = owner;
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
            ...PageAvailability.of(action.availability, offline || expecting),
            ...(action.confirm === undefined
              ? {}
              : { confirm: action.confirm }),
            ...(entry?.row === undefined ? {} : { row: true }),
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
            ...PageAvailability.of(local.availability, offline),
          },
          entry?.input,
          undefined,
        );
      }),
    ];
    const rows = PageRowBlocks.of(view, entries ?? {}, offline || expecting);
    return { forms, links, rows };
  }

  /**
   * Применить исход действия к форме (таблица политик в гайде
   * `channel-package.md`): исполненное и локальное изменение забывают форму,
   * отказ схемы и отказ поля ложатся замечаниями; уже исполненный запрос
   * (`RefusalText.spent`) — забывает, кроме конфликта входа (`input`): там
   * набранное не ушло и остаётся под новым ключом запроса; конфликт версий и
   * прочие — форма цела.
   */
  settle(page: PageForm, outcome: ActionOutcome | LocalOutcome): void {
    switch (outcome.kind) {
      case 'stayed':
      case 'moved':
      case 'exited':
      case 'changed':
        this.drop(page, 'done');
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
    for (const key of this.forms.keys()) this.remove(key);
    this.address = undefined;
  }

  /**
   * Область уходит на другой адрес (`loading`, `refused`): с черновиками формы
   * забыты сразу — запись цела, а ключ не держит тот, кого на экране нет. Без
   * черновиков набранное живёт только в форме — она ждёт смены адреса.
   */
  private release(state: PageViewState): void {
    if (this.drafts === undefined || this.address === undefined) return;
    if (state.address === undefined) return;
    if (JSON.stringify(state.address) !== this.address) this.forget();
  }

  private refused(page: PageForm, refusal: Refusal): void {
    // Данные перечитаны — форма доживёт до `rebase`; ключ черновика прежний.
    if (refusal.code === CoreErrors.VERSION_CONFLICT.code) return;
    // Запрос уже исполнен (другим входом или ранее): повторять его нечего.
    if (RefusalText.spent(refusal)) {
      // Внутри `spent`: новая причина по умолчанию форму сбрасывает.
      this.drop(page, refusal.reason === 'input' ? 'unsent' : 'spent');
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
      key: live === undefined ? `${kind}:${name}` : PageFormSets.keyOf(live),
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
        if (other.startsWith(stale)) this.remove(other);
      }
      const spec = {
        fields,
        ...(editing === undefined ? {} : { editing }),
        ...(this.requestIds === undefined
          ? {}
          : { requestIds: this.requestIds }),
        timeZone: zone,
      };
      const draft = this.drafts?.key(address, kind, name);
      const restored =
        draft === undefined
          ? undefined
          : this.drafts?.restore(draft, input, spec);
      const form = restored ?? InputForm.of(input, spec);
      const created: Live = {
        form,
        input,
        spec: { timeZone: zone },
        stepper: this.stepperOf(form, fields),
        fields: json,
        stop: undefined,
      };
      this.forms.set(key, created);
      if (draft !== undefined) this.drafted.set(form, { key: draft, input });
      created.stop = this.follow(form);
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

  /** Подписки живой формы: сначала черновик, затем наблюдатель. */
  private follow(form: InputForm): () => void {
    const draft = this.drafted.get(form);
    const stopDraft =
      draft === undefined
        ? undefined
        : this.drafts?.follow(draft.key, form, draft.input);
    const stopWatch = this.watch?.(form);
    return () => {
      stopDraft?.();
      stopWatch?.();
    };
  }

  /** `requestId` живой формы; после нового ключа на месте — прежний ключ. */
  private static keyOf({ form, alias }: Live): string {
    const { requestId } = form.toJSON();
    return alias?.requestId === requestId ? alias.key : requestId;
  }

  /** Шаговый режим — от всех полей, включая скрытые: режим не мигает условным полем. */
  private stepperOf(
    form: InputForm,
    fields: readonly ActionField[],
  ): FormStepper | undefined {
    return fields.length > this.stepAfter ? FormStepper.of(form) : undefined;
  }

  /**
   * Исход отправки формы страницы: форма забыта, следующая — новая, с новым
   * ключом черновика; копия той же отправки, поднятая из записи после ухода и
   * возврата, забывается с ней. Набранное, которое исход не забирает (`Fate`),
   * остаётся под новым ключом запроса. Форма, у которой ключ уже другой, к
   * этому исходу не относится. Только здесь стирается запись.
   */
  private drop(page: PageForm, fate: Fate): void {
    const { form } = page;
    if (form === undefined) return;
    const remembered = PageFormSent.of(form);
    const sent = remembered ?? form.toJSON();
    for (const [key, live] of this.forms) {
      if (live.form.toJSON().requestId !== sent.requestId) continue;
      if (fate === 'unsent') {
        this.renew(live, sent.secrets ?? []);
      } else if (
        fate === 'done' &&
        remembered !== undefined &&
        this.typedSince(live.form, remembered, live.form === form)
      ) {
        this.renew(live);
      } else {
        this.remove(key);
      }
    }
    const draft = this.drafted.get(form);
    if (draft === undefined) return;
    this.drafts?.settled(
      draft.key,
      sent,
      draft.input,
      new Set(form.fields().map((field) => field.name)),
      () => this.newRequestId(),
      fate === 'unsent',
    );
  }

  private newRequestId(): string {
    return this.requestIds?.() ?? crypto.randomUUID();
  }

  /**
   * Набрано ли в форме не то, что отправлено. Копия поднята из записи, где
   * помеченных значений нет, — её сравнивают с тем же, что пишется.
   */
  private typedSince(form: InputForm, sent: FormJson, own: boolean): boolean {
    const draft = this.drafted.get(form);
    const written = (json: FormJson) =>
      own || draft === undefined
        ? json
        : PageFormDrafts.excerptOf(json, draft.input);
    const names = new Set(form.fields().map((field) => field.name));
    return (
      PageFormSent.typed(written(form.toJSON()), names) !==
      PageFormSent.typed(written(sent), names)
    );
  }

  /**
   * Тот же черновик под новым ключом запроса; `key` прежний — поля на экране не
   * пересоздаются. Сервер не получил секреты (`lost` — отправленные, и
   * введённые после) — форма поднимается заново и просит ввести их: ядро
   * помнит это только из черновика, и экземпляр формы сменяется.
   */
  private renew(live: Live, lost?: readonly string[]): void {
    const shown = PageFormSets.keyOf(live);
    live.stop?.();
    const json = live.form.toJSON();
    const secrets =
      lost === undefined
        ? []
        : [...new Set([...lost, ...(json.secrets ?? [])])];
    if (secrets.length === 0) PageFormSent.renew(live.form);
    else this.reenter(live, { ...json, secrets });
    live.alias = { requestId: live.form.toJSON().requestId, key: shown };
    live.stop = this.follow(live.form);
    const draft = this.drafted.get(live.form);
    if (draft !== undefined) {
      this.drafts?.keep(draft.key, live.form, draft.input);
    }
  }

  private reenter(live: Live, json: FormJson): void {
    const requestIds = () => this.newRequestId();
    const form = InputForm.fromJson(
      { ...json, requestId: requestIds() },
      live.input,
      { ...live.spec, requestIds },
    );
    if (!form.ok) throw new Error('Форма: свой черновик не разобрался');
    const draft = this.drafted.get(live.form);
    if (draft !== undefined) this.drafted.set(form.value, draft);
    live.form = form.value;
    live.stepper &&= FormStepper.of(form.value);
  }

  private remove(key: string): void {
    this.forms.get(key)?.stop?.();
    this.forms.delete(key);
  }
}
