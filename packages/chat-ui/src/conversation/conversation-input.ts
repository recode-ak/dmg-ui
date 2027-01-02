import type { Trace } from 'dmg-core';
import {
  type ActionView,
  type AddressJson,
  FORM_TEXTS,
  type FormRejection,
  type InstanceView,
} from 'dmg-ui';
import { Wizard } from '../wizard/wizard';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import type {
  WizardAct,
  WizardMove,
  WizardTarget,
} from '../wizard/wizard.types';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  DraftJson,
  RefEntry,
  Sending,
  Serial,
  StepEntry,
} from './conversation.types';
import type { ConversationOutput } from './conversation-output';
import type { ConversationScreens } from './conversation-screens';
import type { WizardForms } from './wizard-forms';
import type { WizardReplies } from './wizard-replies';

/** Части беседы, на которых работает сбор входа. */
type InputParts = {
  readonly screens: ConversationScreens;
  /** Сообщения шага, итога, отмены и продолжения. */
  readonly replies: WizardReplies;
  /** Живое место: шаг — на месте нажатия; заметки и реакции. */
  readonly output: ConversationOutput;
  /** Форма по адресу и цели: схема, поля, зона и ключ повтора. */
  readonly forms: WizardForms;
  /** Вход собран: беседа исполняет цель мастера (`confirmed` — «Да» подтверждения). */
  readonly run: (
    wizard: Wizard,
    trace: Trace,
    confirmed?: boolean,
  ) => Promise<void>;
  /** В живом месте стоит вопрос подтверждения над мастером `draft`. */
  readonly asking: (draft: Serial) => boolean;
  /**
   * Действие вместо «Назад» живого экрана доступно — беседа исполнила его,
   * как нажатие кнопки: `true`; иначе `false`.
   */
  readonly insteadOfBack: (trace: Trace) => Promise<boolean>;
  /**
   * Действие конца разговора живого экрана доступно — беседа исполнила его,
   * как нажатие кнопки: `true`; иначе `false`.
   */
  readonly endTalk: (trace: Trace) => Promise<boolean>;
  /** Снять ссылку из таблицы: дальше она — «Эта кнопка устарела.». */
  readonly forget: (ref: string) => void;
};

/**
 * Сбор входа беседы мастером (D-UI-136): один мастер на беседу, шаг
 * текущего поля и итог, шаги по записям таблицы ссылок (вариант, кнопки
 * мастера, «Ещё»), свободный текст полю или основному действию экрана,
 * отмена с подтверждением и продолжение отложенного ввода. Черновик живой,
 * пока показывается экран его мастера; уход с экрана откладывает его, а не
 * сбрасывает.
 * @see conversation-input.test.ts
 */
export class ConversationInput {
  private wizard: Wizard | undefined;
  /** Снимок мастера до первого показа экрана: форма восстанавливается в зоне места. */
  private pending: DraftJson | undefined;
  /** Текст, что идёт сейчас, заменил введённый под вопросом подтверждения. */
  private replacing = false;
  /** Номер мастера, чья отправка кончилась неизвестным исходом. */
  private unsure: number | undefined;
  /** Снимок прежней версии был с черновиком: первый сигнал ответит фразой о прерванном вводе. */
  private interrupted: boolean;

  constructor(
    private readonly parts: InputParts,
    json?: DraftJson,
    interrupted = false,
  ) {
    this.pending = json;
    this.interrupted = interrupted;
  }

  /** Живой мастер: экран показа совпал с экраном мастера. */
  active(): Wizard | undefined {
    const view = this.view();
    if (view !== undefined) this.parts.forms.bind(view);
    const wizard = this.restore();
    if (wizard === undefined) return undefined;
    if (wizard.parked(this.parts.screens.shownSerial())) return undefined;
    return wizard;
  }

  /**
   * Есть черновик над экраном `serial` — живой или снимка: ревизию и свежие
   * значения сверяет мастер (D-UI-136), перечитывание вид показывает.
   */
  drafts(serial: Serial): boolean {
    if (this.pending !== undefined) return this.pending.screen === serial;
    return this.wizard?.screen() === serial;
  }

  /** Живой мастер черновика `draft`: номер не совпал или мастер отложен — `undefined`. */
  live(draft: Serial): Wizard | undefined {
    const wizard = this.active();
    return wizard !== undefined && wizard.serial() === draft
      ? wizard
      : undefined;
  }

  /** Начать сбор входа цели на экране `screen`: спросить о продолжении или шаг 1. */
  async start(
    screen: Serial,
    address: AddressJson,
    target: WizardTarget,
  ): Promise<void> {
    const view = this.view();
    if (view === undefined || this.parts.screens.current()?.serial !== screen) {
      return;
    }
    this.parts.forms.bind(view);
    const parked = this.restore();
    if (this.offers(parked, screen, address, target)) {
      await this.offer(parked);
      return;
    }
    const wizard = this.create(screen, address, target, view);
    if (wizard === undefined) return;
    this.wizard = wizard;
    await this.ask(wizard);
  }

  /**
   * Начало сигнала: форма отложенного черновика восстанавливается в зоне
   * места. Черновик прежней версии или негодная форма — черновик сброшен,
   * `true` — беседа один раз скажет фразу о прерванном вводе.
   */
  wake(): boolean {
    const view = this.view();
    if (view !== undefined) this.parts.forms.bind(view);
    const dropped = this.pending !== undefined && this.restore() === undefined;
    const interrupted = this.interrupted;
    this.interrupted = false;
    if (!dropped && !interrupted) return false;
    // В чате мог остаться шаг сброшенного мастера — его кнопки мертвы.
    this.parts.output.lapse('step');
    return true;
  }

  /**
   * Ждёт ли беседа сейчас текст в поле-секрет (`F.secret`) — до разбора
   * текста, без новых мастеров и номеров: `step` — живой мастер на шаге
   * секрета; `entry` — без живого мастера текст взяло бы основное действие
   * (доступное или отключённое) с первым полем-секретом или вернул бы к
   * себе черновик, отложенный на шаге секрета; `undefined` — не ждёт.
   */
  awaitsSecret(): 'step' | 'entry' | undefined {
    const live = this.active();
    if (live !== undefined) {
      return ConversationInput.onSecret(live) ? 'step' : undefined;
    }
    const primary = this.primary();
    if (primary === undefined) return undefined;
    const { view, on, action, target } = primary;
    const { kind } = action.availability;
    if (kind !== 'available' && kind !== 'disabled') return undefined;
    if (kind === 'available') {
      const parked = this.restore();
      if (this.offers(parked, on.serial, view.address, target)) {
        return ConversationInput.onSecret(parked) ? 'entry' : undefined;
      }
    }
    return action.fields[0]?.secret === true ? 'entry' : undefined;
  }

  /**
   * Свободный текст: живому мастеру; без мастера — основному действию
   * экрана, если у него есть поля. Иначе текст не принят: заметкой — причина
   * отключённого основного или «Сейчас я не жду текста…», экран не меняется
   * (D-UI-228). `true` — текст ушёл полю-секрету мастера (живого или нового).
   */
  async text(text: string, trace: Trace, marked?: string): Promise<boolean> {
    const live = this.active();
    if (live !== undefined) return this.answer(live, text, trace, marked);
    return this.toPrimary(text, trace, true, marked);
  }

  /**
   * Текст входа с текстом — основному действию только что открытого экрана:
   * отложенный черновик той же цели заменяется без вопроса о продолжении.
   */
  async entry(text: string, trace: Trace): Promise<void> {
    await this.toPrimary(text, trace, false);
  }

  /**
   * Свободный текст без живого мастера; `resumes` — предложить продолжить
   * отложенный черновик той же цели.
   */
  private async toPrimary(
    text: string,
    trace: Trace,
    resumes: boolean,
    marked?: string,
  ): Promise<boolean> {
    const { screens } = this.parts;
    if (this.view()?.primary !== undefined && !(await screens.typed())) {
      return false;
    }
    const primary = this.primary();
    const action = primary?.action;
    if (action?.availability.kind === 'disabled') {
      await this.parts.screens.decline(action.availability.text);
      return false;
    }
    if (
      primary === undefined ||
      action === undefined ||
      action.availability.kind !== 'available' ||
      action.fields.length === 0
    ) {
      await this.unread();
      return false;
    }
    // Вход с текстом (`resumes` ложно) экрана ещё не показывал.
    if (resumes && (await screens.unseen())) return false;
    const { view, on, target } = primary;
    const parked = this.restore();
    if (resumes && this.offers(parked, on.serial, view.address, target)) {
      await this.offer(parked);
      return false;
    }
    const wizard = this.create(on.serial, view.address, target, view);
    if (wizard === undefined) {
      await this.unread();
      return false;
    }
    this.wizard = wizard;
    const kept = resumes ? parked : undefined;
    return this.first(wizard, text, trace, kept, marked);
  }

  /**
   * Первый текст нового мастера основного действия. Проверка поля отказала —
   * принятого ввода нет, и мастер не нужен: замечание — ответом на текст,
   * экран с его действиями и «Назад» не меняется (D-UI-229), отмены нечего
   * подтверждать (R-45, «Без тупиков»). Следующий текст начнёт мастер заново;
   * черновик `parked`, отложенный до текста, остаётся: в чате может стоять
   * вопрос о нём. Иначе — как ответ живому мастеру.
   */
  private async first(
    wizard: Wizard,
    text: string,
    trace: Trace,
    parked: Wizard | undefined,
    marked: string | undefined,
  ): Promise<boolean> {
    const secret = ConversationInput.onSecret(wizard);
    const move = wizard.answer(text, marked);
    if (move.kind === 'refused' && wizard.cursor().kind === 'field') {
      this.wizard = parked;
      await this.parts.screens.decline(move.reason);
      return secret;
    }
    await this.walk(wizard, move, trace);
    return secret;
  }

  /**
   * Текст не принят. «Кнопку выше» зовёт, только если она выше есть: экран
   * стоит в чате и под ним есть что нажать.
   */
  private async unread(): Promise<void> {
    const { screens, output } = this.parts;
    await screens.decline(
      output.noText(output.stands() && screens.pressable()),
    );
  }

  /** Запись — шаг мастера: вариант поля, кнопка мастера или «Ещё» вариантов. */
  static steps(entry: RefEntry): entry is StepEntry {
    return (
      entry.kind === 'choice' ||
      entry.kind === 'wizard' ||
      (entry.kind === 'page' && entry.of === 'field')
    );
  }

  /**
   * Шаг по записи: вариант поля, кнопка мастера или страница. Кнопка
   * пройденного шага — реакция «Этот шаг уже пройден…», мастер и сообщение
   * не меняются; живого мастера нет — «Действие сейчас недоступно.».
   * «Продолжить ввод» и «Начать заново» — только на экране, где продолжение
   * было предложено: тот же адрес и цель мастера среди действий вида.
   */
  async step(entry: StepEntry, trace: Trace): Promise<void> {
    if (
      entry.kind === 'wizard' &&
      (entry.act === 'resume' || entry.act === 'restart')
    ) {
      await this.continueStep(entry, trace);
      return;
    }
    const wizard = this.active();
    if (wizard === undefined) {
      await this.dead(entry.ref, trace);
      return;
    }
    if (!ConversationInput.fits(wizard, entry)) {
      // Нынешнего шага человек не видел: он приходит вместо слов о пройденном.
      if (this.parts.output.missed()) await this.again(wizard);
      else await this.parts.output.react(WIZARD_TEXTS.passed);
      return;
    }
    switch (entry.kind) {
      case 'choice':
        await this.walk(wizard, wizard.choose(entry.field, entry.value), trace);
        return;
      case 'page':
        wizard.page(entry.page);
        await this.ask(wizard);
        return;
      case 'wizard':
        if (await this.repeated(entry.ref, wizard)) return;
        // «Отправить» под итогом, которого человек не видел, дела не зовёт.
        if (entry.act === 'send' && this.parts.output.missed()) {
          await this.again(wizard);
          return;
        }
        await this.act(wizard, entry.act, trace);
        return;
      default:
        return ConversationInput.notStep(entry);
    }
  }

  /**
   * «Продолжить ввод» и «Начать заново»: отложенный мастер живёт на том же
   * экране, где его предложили продолжить, — адрес совпал, цель есть среди
   * действий живого вида. Иначе мастер и экран не меняются.
   */
  private async continueStep(
    entry: Extract<StepEntry, { readonly kind: 'wizard' }>,
    trace: Trace,
  ): Promise<void> {
    const view = this.view();
    if (view !== undefined) this.parts.forms.bind(view);
    const parked = this.restore();
    const on = this.parts.screens.current();
    if (
      parked === undefined ||
      on === undefined ||
      view === undefined ||
      entry.draft !== parked.serial() ||
      !this.offers(parked, on.serial, view.address, parked.target()) ||
      !ConversationInput.hasTarget(view, parked.target())
    ) {
      await this.dead(entry.ref, trace);
      return;
    }
    await this.act(parked, entry.act, trace);
  }

  /**
   * Кнопке `ref` ввода, которого нет. Мёртвый шаг в чате (живого в нём ничего
   * или это его кнопка) — нынешний вид: отговорка повторялась бы на каждое
   * нажатие. Вид пришёл — ссылка нажатой снята: сообщение, где её не убрать,
   * повторит нажатие, а оно уже не «мёртвый шаг». Старая кнопка при живом
   * экране — «Действие сейчас недоступно.».
   */
  async dead(ref: string, trace: Trace): Promise<void> {
    const { screens, output } = this.parts;
    if (await screens.reshown()) return;
    if (output.stands() && !output.refs().includes(ref)) {
      await output.react(CONVERSATION_TEXTS.unavailable);
      return;
    }
    const before = output.attempts();
    await screens.revive(trace);
    if (output.attempts() !== before) this.parts.forget(ref);
  }

  /**
   * Сигнал `cancel` и кнопка «❌ Отмена»: пусто — сразу, иначе подтверждение.
   * Без мастера — конец разговора, если экран его объявил и он доступен,
   * иначе вид заново.
   */
  async cancel(trace: Trace): Promise<void> {
    const wizard = this.active();
    if (wizard === undefined) {
      if (await this.parts.endTalk(trace)) return;
      await this.parts.screens.show();
      return;
    }
    if (!wizard.touched()) {
      await this.dropCancelled();
      return;
    }
    const closes =
      this.unsure === wizard.serial() || this.parts.screens.doubted();
    await this.parts.output.step(
      this.parts.replies.cancelConfirm(wizard, closes),
    );
  }

  /**
   * Мастер бросают: вид заново. Отправленное могло записаться — ввод
   * «закрыт», а не «отменён».
   */
  private async dropCancelled(): Promise<void> {
    const { screens } = this.parts;
    const unsure = this.unsure === this.wizard?.serial();
    this.wizard = undefined;
    const closed = screens.doubted()
      ? CONVERSATION_TEXTS.inputClosed
      : CONVERSATION_TEXTS.cancelled;
    await screens.show(unsure ? CONVERSATION_TEXTS.inputUnsure : closed);
  }

  /**
   * Отправка мастера кончилась отказом, при котором дело могло исполниться:
   * его закрытие скажет об этом. Признак — в памяти, в снимок не идёт.
   */
  unanswered(wizard: Wizard): void {
    this.unsure = wizard.serial();
  }

  /**
   * «Назад»: при живом мастере — шаг назад; на первом шаге и без мастера —
   * действие вместо «Назад», если оно доступно, иначе уход с экрана.
   */
  async back(trace: Trace): Promise<void> {
    const wizard = this.active();
    if (wizard === undefined) {
      if (await this.parts.insteadOfBack(trace)) return;
      await this.parts.screens.back(trace);
      return;
    }
    const move = wizard.prev();
    if (move.kind === 'moved') {
      await this.ask(wizard);
      return;
    }
    if (await this.parts.insteadOfBack(trace)) return;
    if (this.parts.screens.canBack()) {
      await this.parts.screens.back(trace);
      return;
    }
    await this.parts.output.react(WIZARD_TEXTS.first);
  }

  /** Черновик отложен или исполнен: мастера больше нет. */
  drop(): void {
    this.pending = undefined;
    this.wizard = undefined;
    this.parts.output.lapse('step');
  }

  /**
   * Отказ сервера: замечания ложатся на форму, курсор — на первое поле
   * замечания; шаг показывает замечание первой строкой. Не тот мастер —
   * ничего не меняется.
   */
  async rejected(wizard: Wizard, rejection: FormRejection): Promise<void> {
    if (this.wizard !== wizard) return;
    wizard.reject(rejection);
    await this.ask(wizard);
  }

  /**
   * Вид экрана снимка совпал с показанным: ревизия цели мастера, если она
   * была прежней (`from`), — новая. Ревизия, убежавшая у живого мастера
   * (действие того же экрана, подписка), идёт путём конфликта версий — `renew`.
   */
  rebase(serial: Serial, from: number, to: number): void {
    const pending = this.pending;
    if (pending !== undefined) {
      if (pending.screen !== serial) return;
      if (pending.target.revision !== from) return;
      this.pending = {
        ...pending,
        target: { ...pending.target, revision: to },
      };
      return;
    }
    const wizard = this.wizard;
    if (wizard === undefined || wizard.screen() !== serial) return;
    if (wizard.target().revision !== from) return;
    this.wizard = wizard.moved(serial, to);
  }

  /**
   * Конфликт версий: живой мастер — на ревизию живого вида, номер экрана
   * прежний. Значения, курсор, страница и база `expectedVersion` остаются у
   * той же формы. Живого мастера нет — `undefined`.
   */
  renew(revision: number): Wizard | undefined {
    const wizard = this.active();
    if (wizard === undefined) return undefined;
    const moved = wizard.moved(wizard.screen(), revision);
    this.wizard = moved;
    return moved;
  }

  /** Для снимка беседы: мастер — живой или отложенный. */
  toJSON(): DraftJson | undefined {
    return this.pending ?? this.wizard?.toJSON();
  }

  /** Снимок мастера — в мастер: зона места уже связана живым видом. */
  private restore(): Wizard | undefined {
    const pending = this.pending;
    if (pending === undefined) return this.wizard;
    this.pending = undefined;
    this.wizard = Wizard.from(pending, this.parts.forms);
    return this.wizard;
  }

  /**
   * Текст полю: не понят каналом — поле ждёт, замечание схемы — в шаге.
   * `true` — поле шага было секретом (принят текст или нет).
   */
  private async answer(
    wizard: Wizard,
    text: string,
    trace: Trace,
    marked: string | undefined,
  ): Promise<boolean> {
    const secret = ConversationInput.onSecret(wizard);
    const asked = this.parts.asking(wizard.serial())
      ? this.entered(wizard)
      : undefined;
    const move = wizard.answer(text, marked);
    if (move.kind === 'refused') {
      // На итоге текст ничего не отправляет — подсказка реакцией; иначе
      // замечание схемы уже в форме и шаг покажет его первой строкой.
      if (wizard.cursor().kind === 'summary') {
        await this.parts.output.react(move.reason);
      } else await this.ask(wizard);
      return secret;
    }
    this.replacing = asked !== undefined && asked !== this.entered(wizard);
    try {
      await this.walk(wizard, move, trace);
    } finally {
      this.replacing = false;
    }
    return secret;
  }

  /**
   * Введённое человеком значение поля курсора; не введено — `undefined`.
   * Секрет читается только как «задан», и замену его не отличить.
   */
  private entered(wizard: Wizard): string | undefined {
    const cursor = wizard.cursor();
    const view = this.view();
    if (cursor.kind !== 'field' || view === undefined) return undefined;
    const form = wizard.form();
    return form.field(cursor.name).source === 'entered'
      ? form.valueText(cursor.name, view.context)
      : undefined;
  }

  /** Курсор мастера — на поле-секрете. */
  private static onSecret(wizard: Wizard): boolean {
    const cursor = wizard.cursor();
    return (
      cursor.kind === 'field' &&
      wizard.form().field(cursor.name).secret === true
    );
  }

  /** Кнопка мастера по её действию. */
  private async act(
    wizard: Wizard,
    act: WizardAct,
    trace: Trace,
  ): Promise<void> {
    switch (act) {
      case 'next':
        await this.walk(wizard, wizard.next(), trace);
        return;
      case 'prev':
        await this.walk(wizard, wizard.prev(), trace);
        return;
      case 'clear':
        await this.walk(wizard, wizard.clear(), trace);
        return;
      case 'send':
        await this.parts.run(wizard, trace);
        return;
      case 'cancel':
        await this.cancel(trace);
        return;
      case 'cancelYes':
        await this.dropCancelled();
        return;
      case 'cancelNo':
        await this.ask(wizard);
        return;
      case 'resume':
        await this.resume(wizard);
        return;
      case 'restart':
        await this.restart(wizard);
        return;
      // Памятка — вне места: мастер, шаг и черновик прежние.
      case 'format':
        await this.parts.output.aside(this.parts.replies.memo());
        return;
      default: {
        const unknownAct: never = act;
        throw new Error(
          `ConversationInput: неизвестная кнопка мастера ${String(unknownAct)}`,
        );
      }
    }
  }

  /** Ход мастера: шаг, отправка или причина отказа реакцией на нажатие. */
  private async walk(
    wizard: Wizard,
    move: WizardMove,
    trace: Trace,
  ): Promise<void> {
    switch (move.kind) {
      case 'moved':
        await this.ask(wizard);
        return;
      case 'refused':
        await this.parts.output.react(move.reason);
        return;
      case 'unclear':
        await this.ask(wizard, CONVERSATION_TEXTS.choose);
        return;
      case 'send':
        await this.parts.run(wizard, trace);
        return;
      default: {
        const unknownMove: never = move;
        throw new Error(
          `ConversationInput: неизвестный ход мастера ${String(unknownMove)}`,
        );
      }
    }
  }

  /** Шаг или итог живого мастера заново (возврат с подтверждения). */
  async reask(wizard: Wizard): Promise<void> {
    await this.ask(wizard);
  }

  /**
   * Что вопрос подтверждения говорит об уходящем мастером: значение
   * единственного поля и что прежнее, о котором спрашивали, заменено.
   */
  sending(wizard: Wizard): Sending {
    const view = this.view();
    const sent =
      view === undefined
        ? undefined
        : this.parts.replies.sent(wizard, view.context);
    return {
      ...(this.replacing ? { lead: CONVERSATION_TEXTS.replaced } : {}),
      ...(sent === undefined ? {} : { sent }),
    };
  }

  /**
   * Шаг вместо жеста по тому, чего человек не видел: показ не дошёл
   * (D-UI-268). Исход отправки неизвестен — слова о записи не теряются.
   */
  async again(wizard: Wizard): Promise<void> {
    const { screens } = this.parts;
    const unsure = screens.doubted() && screens.unsureDeed();
    await this.ask(wizard, unsure ? ConversationInput.unsureNote() : undefined);
  }

  /**
   * «Отправить» и «Да», нажатые вместе с уже повторённой отправкой под
   * сомнением, — не дело, а шаг заново со словами проверки (D-UI-267).
   */
  async repeated(ref: string, wizard: Wizard): Promise<boolean> {
    const { screens } = this.parts;
    if (!screens.repeats(ref)) return false;
    await this.ask(
      wizard,
      screens.unsureDeed()
        ? ConversationInput.unsureNote()
        : CONVERSATION_TEXTS.stale,
    );
    return true;
  }

  /** Слова над шагом ввода, чьё дело могло исполниться. */
  static unsureNote(): string {
    return `${FORM_TEXTS.unsure} ${CONVERSATION_TEXTS.checkByCancel(WIZARD_TEXTS.cancel)}`;
  }

  /** «Да» подтверждения: повторная отправка живого мастера с тем же ключом повтора. */
  async confirmed(wizard: Wizard, trace: Trace): Promise<void> {
    await this.parts.run(wizard, trace, true);
  }

  /** Продолжение на нынешнем экране: номер экрана и ревизия цели — новые. */
  private async resume(parked: Wizard): Promise<void> {
    const live = this.parts.screens.current();
    if (live === undefined) {
      await this.parts.output.react(CONVERSATION_TEXTS.unavailable);
      return;
    }
    const view = live.instance.view();
    this.wizard = parked.moved(live.serial, view.revision);
    await this.ask(this.wizard);
  }

  /** Новый мастер той же цели: шаг 1, прежние значения не возвращаются. */
  private async restart(parked: Wizard): Promise<void> {
    const live = this.parts.screens.current();
    if (live === undefined) {
      await this.parts.output.react(CONVERSATION_TEXTS.unavailable);
      return;
    }
    const view = live.instance.view();
    const target = parked.target();
    const fresh: WizardTarget =
      target.kind === 'action'
        ? { kind: 'action', action: target.action, revision: view.revision }
        : { kind: 'local', local: target.local, revision: view.revision };
    const wizard = this.create(live.serial, view.address, fresh, view);
    if (wizard === undefined) return;
    this.wizard = wizard;
    await this.ask(wizard);
  }

  /** Шаг или итог живого мастера; `note` — приписка после полосы. */
  private async ask(wizard: Wizard, note?: string): Promise<void> {
    const view = this.view();
    if (view === undefined) return;
    this.parts.forms.bind(view);
    const { replies, output } = this.parts;
    const question = replies.step(wizard, view.context, note);
    const prior = replies.prior(wizard);
    await output.step(...(prior === undefined ? [] : [prior]), question);
  }

  /** Новый мастер цели на экране `view`; схемы входа нет — `undefined`. */
  private create(
    screen: Serial,
    address: AddressJson,
    target: WizardTarget,
    view: InstanceView,
  ): Wizard | undefined {
    const form = this.parts.forms.start(address, target, view);
    return form === undefined
      ? undefined
      : Wizard.start(this.parts.screens.issue(), screen, address, target, form);
  }

  /** Отложенный черновик той же цели и адреса: спросить о продолжении. */
  private offers(
    wizard: Wizard | undefined,
    screen: Serial,
    address: AddressJson,
    target: WizardTarget,
  ): wizard is Wizard {
    if (wizard === undefined || !wizard.parked(screen)) return false;
    if (!ConversationInput.sameTarget(wizard.target(), target)) return false;
    return JSON.stringify(wizard.address()) === JSON.stringify(address);
  }

  /** Вопрос о продолжении отложенного ввода. */
  private async offer(wizard: Wizard): Promise<void> {
    const label =
      this.parts.forms.label(wizard.address(), wizard.target()) ?? '';
    await this.parts.output.step(this.parts.replies.unfinished(wizard, label));
  }

  /** Основное действие живого экрана и цель его ввода; нет экрана или основного — `undefined`. */
  private primary():
    | {
        readonly view: InstanceView;
        readonly on: { readonly serial: Serial };
        readonly action: ActionView;
        readonly target: WizardTarget;
      }
    | undefined {
    const view = this.view();
    const on = this.parts.screens.current();
    const action = view?.actions.find((item) => item.name === view.primary);
    if (view === undefined || on === undefined || action === undefined) {
      return undefined;
    }
    const target = {
      kind: 'action',
      action: action.name,
      revision: view.revision,
    } as const;
    return { view, on, action, target };
  }

  /** Вид живого экрана. */
  private view(): InstanceView | undefined {
    return this.parts.screens.current()?.instance.view();
  }

  /** Цель мастера есть среди действий или локальных действий живого вида. */
  private static hasTarget(view: InstanceView, target: WizardTarget): boolean {
    return target.kind === 'action'
      ? view.actions.some((action) => action.name === target.action)
      : view.locals.some((local) => local.name === target.local);
  }

  /** Та же цель: вид и имя совпали, ревизия — нет (возврат даёт новую). */
  private static sameTarget(left: WizardTarget, right: WizardTarget): boolean {
    if (left.kind === 'action' && right.kind === 'action') {
      return left.action === right.action;
    }
    if (left.kind === 'local' && right.kind === 'local') {
      return left.local === right.local;
    }
    return false;
  }

  /** Запись — шаг этого мастера и его текущего места (поле или итог). */
  private static fits(wizard: Wizard, entry: StepEntry): boolean {
    const cursor = wizard.cursor();
    const at = cursor.kind === 'field' ? cursor.name : '';
    switch (entry.kind) {
      case 'choice':
        return entry.draft === wizard.serial() && entry.field === at;
      case 'wizard':
        return entry.draft === wizard.serial() && entry.at === at;
      case 'page':
        return entry.owner === wizard.serial();
      default: {
        const unknownKind: never = entry;
        return unknownKind;
      }
    }
  }

  /** Запись другого вида (ERR-06): в тексте ничего из записи. */
  private static notStep(entry: never): never {
    throw new Error(`ConversationInput: запись ${String(entry)} — не шаг`);
  }
}
