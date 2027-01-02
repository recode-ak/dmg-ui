import { CoreErrors, Trace } from 'dmg-core';
import {
  type ActionOutcome,
  type AnyUiSetDef,
  type FieldIssue,
  FORM_TEXTS,
  type InstanceView,
  type Refusal,
  RefusalText,
  type ScreenInstance,
  type UiIds,
  type UnavailableReason,
} from 'dmg-ui';
import type { ScreenComposer } from '../view/screen-composer';
import type { Wizard } from '../wizard/wizard';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { Serial } from './conversation.types';
import { ConversationInput } from './conversation-input';
import type { ConversationOutput } from './conversation-output';
import { ConversationReplies } from './conversation-replies';
import type { ConversationScreens, Deed } from './conversation-screens';

/** Живой экран, на котором исполняется действие. */
export type OnScreen = {
  readonly serial: Serial;
  readonly instance: ScreenInstance;
};

/** Действие живого экрана: имя, ревизия показа, собранный вход. */
export type ActTarget = {
  readonly action: string;
  readonly revision: number;
  readonly input: unknown;
  readonly confirmed: boolean;
  /** Ключ повтора мастера — причина следа вызова (D-56). */
  readonly requestId?: string;
  /** База правки, которую человек видел (D-57). */
  readonly expectedVersion?: number;
};

/** Части беседы, на которых работают политики исходов. */
type OutcomeParts = {
  readonly screens: ConversationScreens;
  readonly replies: ConversationReplies;
  /** Живое место: шаг подтверждения и реакции на нажатие. */
  readonly output: ConversationOutput;
  /** Текст отказа: у кода из `catches` — текст представления. */
  readonly composer: ScreenComposer;
  /** Мастер беседы — для отказа сервера, смены шага и отправки. */
  readonly input: ConversationInput;
  /** Def экрана живого вида — признак действия-ссылки (D-UI-168). */
  readonly ids: UiIds;
  /** Действия экрана в наборе: свои и варианты вкладов его мест. */
  readonly set: AnyUiSetDef;
};

/**
 * Исполнение действия живого экрана и политика по исходу ядра (D-UI-54,
 * D-UI-90, D-UI-96); таблица исходов — гайд `channel-package.md`, §4. Неизвестный
 * исход — дефект беседы, бросок (ERR-06).
 */
export class ConversationOutcomes {
  constructor(private readonly parts: OutcomeParts) {}

  /** Вход мастера собран: исполнение его цели на живом экране. */
  async run(wizard: Wizard, trace: Trace, confirmed = false): Promise<void> {
    const { screens } = this.parts;
    const on = await screens.onScreen(wizard.screen());
    if (on === undefined) return;
    if (!(await screens.ahead())) return;
    // Догнанный вид тот же — черновик уже на новой ревизии.
    const draft = this.parts.input.live(wizard.serial()) ?? wizard;
    const target = draft.target();
    switch (target.kind) {
      case 'action': {
        const submitted = draft.submit();
        if (!submitted.ok) {
          await this.parts.output.react(submitted.error.reason);
          return;
        }
        const { input, requestId, expectedVersion } = submitted.value;
        // Причина вызова — ключ мастера, цепочка и канал — от следа сигнала.
        const cause = Trace.fromRequest({
          requestId,
          correlationId: trace.correlationId,
          channel: trace.channel,
        });
        await this.act(
          on,
          {
            action: target.action,
            revision: target.revision,
            input,
            confirmed,
            requestId,
            ...(expectedVersion === undefined ? {} : { expectedVersion }),
          },
          cause,
          draft,
        );
        return;
      }
      case 'local': {
        // Ревизию локального действия ядро не проверяет — проверяет беседа.
        if (target.revision !== on.instance.view().revision) {
          if (draft !== undefined) {
            await this.conflict('local', target.local, trace, draft);
            return;
          }
          this.drop(draft);
          await screens.show(CONVERSATION_TEXTS.stale);
          return;
        }
        const submitted = draft.submit();
        if (!submitted.ok) {
          await this.parts.output.react(submitted.error.reason);
          return;
        }
        const { input } = submitted.value;
        await this.local(
          on.instance,
          target.local,
          Object.keys(input).length === 0 ? undefined : input,
          draft,
        );
        return;
      }
      default: {
        const unknownKind: never = target;
        throw new Error(
          `Conversation: неизвестная цель ${(unknownKind as { readonly kind: string }).kind}`,
        );
      }
    }
  }

  /**
   * Действие живого экрана; `wizard` — мастер собранного входа. Запись,
   * ведущая к действию-ссылке Def (вариант, показанный до подъёма, D-UI-168), —
   * «Эта кнопка устарела.» без исполнителя: ссылку исполнить нельзя. Ревизия
   * проверяется раньше — при сменившемся виде ответит исполнитель
   * («Экран обновился.»). `repeated` — вопрос разговора уже повторён после
   * `stale`, второго повтора нет.
   */
  async act(
    on: OnScreen,
    target: ActTarget,
    trace: Trace,
    wizard?: Wizard,
    repeated = false,
  ): Promise<void> {
    if (
      target.revision === on.instance.view().revision &&
      this.isLink(on, target.action)
    ) {
      this.drop(wizard);
      // «Да» подтверждения: место занято вопросом — вид снова (D-UI-199).
      if (target.confirmed) {
        await this.parts.screens.show(this.parts.output.unknownRefText());
      } else await this.parts.output.unknownRef();
      return;
    }
    const call = () =>
      on.instance.act({
        action: target.action,
        input: target.input,
        revision: target.revision,
        confirmed: target.confirmed,
        ...(target.requestId === undefined
          ? {}
          : { requestId: target.requestId }),
        ...(target.expectedVersion === undefined
          ? {}
          : { expectedVersion: target.expectedVersion }),
        keepsView: true,
        trace: trace.toJSON(),
      });
    const outcome = this.calls(on, target)
      ? await this.parts.screens.during(
          trace,
          this.actionOf(on, target.action)?.action.repeat !== undefined,
          call,
        )
      : await call();
    await this.settle(on, target, outcome, trace, wizard, repeated);
  }

  /** Локальное действие живого экрана; `wizard` — мастер собранного входа. */
  async local(
    instance: ScreenInstance,
    name: string,
    input?: unknown,
    wizard?: Wizard,
  ): Promise<void> {
    const { screens } = this.parts;
    const outcome = await instance.local({ name, input });
    switch (outcome.kind) {
      case 'changed':
        this.drop(wizard);
        await screens.show();
        return;
      case 'rejected':
        await this.rejected(outcome.issues, wizard);
        return;
      case 'refused':
        if (wizard !== undefined) {
          await this.parts.input.rejected(wizard, {
            issues: [this.issueOf(instance.view(), outcome.refusal)],
          });
          return;
        }
        this.drop(wizard);
        await screens.show(outcome.refusal.text);
        return;
      case 'unavailable':
        await this.unavailable(outcome.reason, false);
        return;
      default:
        ConversationOutcomes.unknown(outcome);
    }
  }

  /**
   * Нажатие по отключённому варианту (D-UI-105): ответ по живому виду в
   * момент нажатия, ядро не вызывается. Всё ещё отключено — причина реакцией
   * на нажатие; стало доступно — вид заново с «Экран обновился.» (исполнять
   * по прежней ссылке нельзя); скрыто или пропало — «Действие сейчас
   * недоступно.», прежняя причина не раскрывается.
   */
  async disabled(on: OnScreen, name: string): Promise<void> {
    const { screens, output } = this.parts;
    const view = on.instance.view();
    // Имена действий и локальных на экране не пересекаются — правило графа UI-21.
    const item =
      view.actions.find((action) => action.name === name) ??
      view.locals.find((local) => local.name === name);
    if (item === undefined) {
      await output.react(CONVERSATION_TEXTS.unavailable);
      return;
    }
    const { availability } = item;
    switch (availability.kind) {
      case 'disabled':
        await output.react(availability.text);
        return;
      case 'available':
        await screens.show(CONVERSATION_TEXTS.stale);
        return;
      default: {
        const unknownKind: never = availability;
        throw new Error(
          `Conversation: неизвестный ответ доступности ${(unknownKind as { readonly kind: string }).kind}`,
        );
      }
    }
  }

  /** Политика по исходу действия. */
  private async settle(
    on: OnScreen,
    target: ActTarget,
    outcome: ActionOutcome,
    trace: Trace,
    wizard: Wizard | undefined,
    repeated: boolean,
  ): Promise<void> {
    const { screens, replies, output } = this.parts;
    const { instance } = on;
    const caught = instance.caughtBy(outcome);
    switch (outcome.kind) {
      // Заметка экрана (D-UI-175) — готовый текст ядра перед видом.
      case 'moved':
        this.drop(wizard);
        this.executed(on, target.action, trace, caught);
        await screens.openJson(
          outcome.address,
          trace,
          outcome.note,
          this.deed(on, target.action, caught).said,
        );
        return;
      case 'stayed':
        this.drop(wizard);
        await screens.acted(
          trace,
          outcome.note,
          this.deed(on, target.action, caught),
        );
        return;
      case 'exited': {
        this.drop(wizard);
        const view = instance.view();
        const lead = replies.exit(view, outcome.exit, outcome.data);
        this.executed(on, target.action, trace, caught, true);
        await screens.exited(
          view.screen,
          outcome.exit,
          outcome.data,
          trace,
          lead,
        );
        return;
      }
      case 'confirm':
        await output.step(
          replies.confirm(
            outcome.label,
            outcome.description,
            wizard === undefined
              ? {
                  screen: on.serial,
                  revision: target.revision,
                  action: target.action,
                  input: target.input,
                }
              : {
                  screen: on.serial,
                  revision: target.revision,
                  action: target.action,
                  draft: wizard.serial(),
                },
            wizard === undefined ? {} : this.parts.input.sending(wizard),
          ),
        );
        return;
      case 'rejected': {
        // Замечание без поля разговору спросить нечем — вид с ним.
        const forgets =
          wizard !== undefined &&
          this.forgets(instance, wizard) &&
          outcome.issues.every((issue) => issue.field === undefined);
        if (forgets) this.drop(wizard);
        await this.rejected(outcome.issues, forgets ? undefined : wizard);
        return;
      }
      case 'refused':
        if (RefusalText.mayHaveRun(outcome.refusal)) {
          screens.doubt(trace, outcome.refusal.reason !== 'executed');
          if (wizard !== undefined) this.parts.input.unanswered(wizard);
        }
        if (wizard !== undefined && !this.forgets(instance, wizard)) {
          await this.refused(
            instance.view(),
            target,
            outcome.refusal,
            trace,
            wizard,
          );
          return;
        }
        this.drop(wizard);
        // Конфликт версий без мастера — тот же путь, что с мастером:
        // перечитать экран, иначе повтор несёт ту же устаревшую версию
        // записи и снова получает отказ (D-UI-136).
        if (outcome.refusal.code === CoreErrors.VERSION_CONFLICT.code) {
          if ((await screens.renewed(trace)) !== undefined) {
            await screens.show(FORM_TEXTS.conflict);
          } else {
            await screens.unread(
              trace,
              this.said(instance.view(), outcome.refusal),
            );
          }
          return;
        }
        if (outcome.refusal.again) {
          await screens.again(this.said(instance.view(), outcome.refusal));
          return;
        }
        await screens.show(this.said(instance.view(), outcome.refusal));
        return;
      case 'stale':
        if (wizard !== undefined) {
          if (!this.forgets(instance, wizard)) {
            await this.conflict('action', target.action, trace, wizard);
            return;
          }
          // Действие не вызвано: вопрос разговора — ещё раз на свежем виде.
          if (!repeated) {
            const { revision } = instance.view();
            await this.act(on, { ...target, revision }, trace, wizard, true);
            return;
          }
        }
        this.drop(wizard);
        await screens.show(CONVERSATION_TEXTS.stale);
        return;
      case 'unavailable': {
        const forgets = wizard !== undefined && this.forgets(instance, wizard);
        this.drop(wizard);
        // Разговор: вопрос отправлен без шага — отвечает вид, а не реакция.
        if (forgets) {
          await screens.show(CONVERSATION_TEXTS.unavailable);
          return;
        }
        await this.unavailable(outcome.reason, target.confirmed);
        return;
      }
      default:
        ConversationOutcomes.unknown(outcome);
    }
  }

  /**
   * Отказ сервера при живом мастере: конфликт версий — перечитать экран и
   * нетронутые поля, затем шаг; `REQUEST_CONFLICT` с другим входом или уже
   * исполненный запрос — мастер отброшен, вид с текстом отказа; иной отказ — на
   * форму (поле из `catches` или итог), введённое цело. Вид экрана не
   * показывается.
   */
  private async refused(
    view: InstanceView,
    target: ActTarget,
    refusal: Refusal,
    trace: Trace,
    wizard: Wizard,
  ): Promise<void> {
    if (refusal.code === CoreErrors.VERSION_CONFLICT.code) {
      await this.conflict('action', target.action, trace, wizard);
      return;
    }
    if (RefusalText.spent(refusal)) {
      this.drop(wizard);
      await this.parts.screens.show(this.said(view, refusal));
      return;
    }
    const cancel = WIZARD_TEXTS.cancel;
    await this.parts.input.rejected(wizard, {
      issues: [
        {
          ...this.issueOf(view, refusal),
          text: this.said(view, refusal, cancel),
        },
      ],
    });
  }

  /**
   * Отказ отправки словами: свой текст экрана главнее, иначе — с тем, что
   * известно об исходе; `cancel` — подпись отмены живого мастера.
   */
  private said(view: InstanceView, refusal: Refusal, cancel?: string): string {
    const text = this.parts.composer.refusal(view, refusal);
    return text === refusal.text
      ? ConversationReplies.outcome(refusal, cancel)
      : text;
  }

  /** Дело могло записаться, а ответа не было: слова о записи и шаг живого ввода. */
  unsure(wizard: Wizard, trace: Trace): Promise<void> {
    const target = wizard.target();
    return this.conflict(
      target.kind,
      target.kind === 'action' ? target.action : target.local,
      trace,
      wizard,
    );
  }

  /**
   * Конфликт версий: экран перечитан, живой мастер — на ревизии живого вида,
   * нетронутые поля взяли свежие начальные, введённое осталось; курсор —
   * на первом поле, чьё значение на сервере изменилось, иначе прежний.
   * Заметка о свежих данных, на экране под сомнением — о записи; затем шаг.
   */
  private async conflict(
    kind: 'action' | 'local',
    name: string,
    trace: Trace,
    wizard: Wizard,
  ): Promise<void> {
    const { screens, input, output } = this.parts;
    const before = ConversationOutcomes.valuesOf(wizard);
    // Читается до перечитывания: оно снимает сомнение.
    const doubted = screens.doubted();
    const unsure = doubted && screens.unsureDeed();
    // Проверка после падения посреди дела с `repeat`: чужой правки не было.
    const crashed = screens.doubtedByRepeat();
    const checked = crashed ? CONVERSATION_TEXTS.stale : FORM_TEXTS.conflict;
    const note = unsure ? ConversationInput.unsureNote() : checked;
    const view = await screens.renewed(trace);
    if (view === undefined) {
      // Прочитать не вышло: ввод и шаг на месте, следующая отправка прочтёт снова.
      await output.note(CONVERSATION_TEXTS.notReread);
      await input.reask(wizard);
      return;
    }
    const live = input.renew(view.revision);
    if (live === undefined) return;
    if (kind === 'action') {
      const action = view.actions.find((item) => item.name === name);
      if (action === undefined) {
        if (unsure || crashed) await output.note(note);
        await input.reask(live);
        return;
      }
      live.form().rebase({
        fields: action.fields,
        ...(action.editing === undefined ? {} : { editing: action.editing }),
      });
    } else {
      const local = view.locals.find((item) => item.name === name);
      if (local === undefined) {
        if (unsure || crashed) await output.note(note);
        await input.reask(live);
        return;
      }
      live.form().rebase({ fields: local.fields });
    }
    const changed = ConversationOutcomes.firstChanged(before, live);
    if (changed !== undefined) live.at({ kind: 'field', name: changed });
    await output.note(note);
    await input.reask(live);
  }

  /** Замечание отказа с текстом представления экрана, если у кода свой ответ. */
  private issueOf(view: InstanceView, refusal: Refusal): FieldIssue {
    return {
      ...(refusal.field === undefined ? {} : { field: refusal.field }),
      text: this.parts.composer.refusal(view, refusal),
    };
  }

  /** Значения полей мастера — для поиска изменившегося на сервере. */
  private static valuesOf(wizard: Wizard): ReadonlyMap<string, string> {
    return new Map(
      wizard
        .form()
        .fields()
        .map((field) => [field.name, JSON.stringify(field.value)]),
    );
  }

  /** Первое поле маршрута, чьё значение изменилось после перечитывания. */
  private static firstChanged(
    before: ReadonlyMap<string, string>,
    wizard: Wizard,
  ): string | undefined {
    const field = wizard
      .form()
      .fields()
      .find(
        (item) =>
          item.visible && JSON.stringify(item.value) !== before.get(item.name),
      );
    return field?.name;
  }

  /**
   * Отвергнутый вход: мастер получает замечания и показывает шаг поля с
   * замечанием первой строкой; без мастера — вид с текстом замечания.
   */
  private async rejected(
    issues: readonly FieldIssue[],
    wizard: Wizard | undefined,
  ): Promise<void> {
    if (wizard !== undefined) {
      await this.parts.input.rejected(wizard, { issues });
      return;
    }
    await this.parts.screens.show(
      issues[0]?.text ?? CONVERSATION_TEXTS.unavailable,
    );
  }

  /**
   * Отказанный ввод не держать: у экрана-разговора действие с одним полем
   * слушает дальше — следующий текст новый вопрос, а введённое человек видит
   * в своей переписке.
   */
  private forgets(instance: ScreenInstance, wizard: Wizard): boolean {
    const def = this.parts.ids.findScreen(instance.view().screen);
    return def?.talk !== undefined && wizard.form().fields().length === 1;
  }

  /** Мастер собранного входа больше не нужен: исход исполнен или отброшен. */
  private drop(wizard: Wizard | undefined): void {
    if (wizard !== undefined) this.parts.input.drop();
  }

  /**
   * Действие недоступно. `unknown` — у живого экрана действия нет: ушло
   * выпуском, а кнопка осталась в чате (R-43) — ожидаемое событие, не дефект:
   * «кнопка устарела», как у ссылки Def (D-UI-168). `step` — живое место
   * занято подтверждением («Да» исчезнувшего действия), а не видом: вид
   * снова с той же заметкой, иначе шаг исчезнувшего действия остался бы
   * перед человеком. Мастера исчезнувшей цели здесь не бывает: черновик без
   * цели в живом виде подъём отбрасывает.
   */
  private async unavailable(
    reason: UnavailableReason,
    step: boolean,
  ): Promise<void> {
    const { output, screens } = this.parts;
    if (reason === 'unknown') {
      if (step) await screens.show(output.unknownRefText());
      else await output.unknownRef();
      return;
    }
    if (reason === 'closed') await this.parts.output.closed();
    else await this.parts.output.react(CONVERSATION_TEXTS.unavailable);
  }

  /** Дело уйдёт в UC: он есть, вопрос не нужен или отвечен, ревизия живая. */
  private calls(on: OnScreen, target: ActTarget): boolean {
    const action = this.actionOf(on, target.action)?.action;
    return (
      action?.uc !== undefined &&
      (action.confirm === undefined || target.confirmed) &&
      target.revision === on.instance.view().revision
    );
  }

  /**
   * Действие `name` живого экрана в наборе — ссылка (D-UI-168): своя или
   * вариант-ссылка вклада места (`UiSetDef.actionsOf`).
   */
  private isLink(on: OnScreen, name: string): boolean {
    const def = this.parts.ids.findScreen(on.instance.view().screen);
    if (def === undefined) return false;
    const actions = this.parts.set.actionsOf(def);
    return Object.hasOwn(actions, name) && actions[name]?.link !== undefined;
  }

  /**
   * Дело сделано, а новый экран ещё не встал: прежний — под сомнением. Бросит
   * порт `contexts` — его кнопка проверит, а не исполнит снова. Действие без
   * UC дела не делает. `closed` — уход выходом.
   */
  private executed(
    on: OnScreen,
    name: string,
    trace: Trace,
    caught: Refusal | undefined,
    closed = false,
  ): void {
    if (this.actionOf(on, name)?.action.uc !== undefined) {
      const { unsure } = this.deed(on, name, caught);
      this.parts.screens.doubt(trace, unsure, closed);
    }
  }

  /** Действие живого экрана в наборе и Def экрана. */
  private actionOf(on: OnScreen, name: string) {
    const def = this.parts.ids.findScreen(on.instance.view().screen);
    if (def === undefined) return undefined;
    const action = this.parts.set.actionsOf(def)[name];
    return action === undefined ? undefined : { def, action };
  }

  /**
   * Что с делом при `stayed`, `moved` и `exited`: без `caught` действие с UC
   * удалось. С ним экран сам показывает отказ; беседа добавляет слова только
   * там, где дело могло исполниться.
   */
  private deed(on: OnScreen, name: string, caught?: Refusal): Deed {
    if (this.actionOf(on, name)?.action.uc === undefined) {
      return { unsure: false };
    }
    if (caught === undefined) {
      return { said: CONVERSATION_TEXTS.done, unsure: false };
    }
    if (!RefusalText.mayHaveRun(caught) || caught.reason === 'executed') {
      return { unsure: false };
    }
    return { said: `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`, unsure: true };
  }

  /** Исход, которого беседа не знает (новый в ядре), — дефект беседы, бросок (ERR-06); в тексте — только вид. */
  private static unknown(outcome: never): never {
    throw new Error(
      `Conversation: неизвестный исход ${(outcome as { readonly kind: string }).kind}`,
    );
  }
}
