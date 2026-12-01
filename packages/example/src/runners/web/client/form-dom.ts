import { PAGE_TEXTS } from 'dmg-ui/web-ui';
import { ControlIds } from '../../../frontend/web-kit/control-ids';
import type {
  FormModel,
  StepperModel,
} from '../../../frontend/web-kit/region-model.types';
import type { BodyDomSpec } from './body-dom.types';
import { STEP_MARKS } from './client-texts.const';
import { h } from './dom-element';
import { FieldDom } from './field-dom';
import type { FieldView } from './field-dom.types';
import { FocusKeeper } from './focus-keeper';

/**
 * Одна форма области: поля по реестру виджетов, кнопка «Отправить» с воротами
 * ядра, степпер шагового режима. Подписана на форму ядра: пока структура
 * (`FormModel.shape`) та же, обновляет только производное — кнопку, замечания,
 * счётчики, блокировки вариантов, секрет — и не трогает значение элемента в
 * фокусе; структура другая — пересобирает форму с сохранением фокуса.
 * Нативной отправки нет: `submit` перехвачен, вход уходит событием.
 */
export class FormDom {
  private readonly fields: FieldDom;
  private element: HTMLFormElement | undefined;
  private shape = '';
  private views: FieldView[] = [];
  private notes: HTMLElement | undefined;
  private gate: HTMLButtonElement | undefined;
  private reasonNote: HTMLElement | undefined;
  private chips: HTMLElement[] = [];
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly spec: BodyDomSpec,
    private readonly name: string,
    private readonly revision: number | undefined,
  ) {
    this.fields = new FieldDom({ region: spec.name, frame: spec.frame });
  }

  /** Форма по модели и подписка на живую форму ядра. */
  build(model: FormModel): HTMLFormElement {
    this.element = this.assemble(model);
    const live = this.spec.frame.pageOf(this.name)?.form;
    if (live !== undefined) {
      let first = true;
      this.unsubscribe = live.subscribe(() => {
        // Первый вызов — немедленный, с тем, что уже построено.
        if (first) return;
        this.sync();
      });
      first = false;
    }
    return this.element;
  }

  /** Снять подписку: тело области пересоздаётся или область закрыта. */
  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  private assemble(model: FormModel): HTMLFormElement {
    this.shape = model.shape;
    this.views = model.fields.map((field) => this.fields.build(model, field));
    this.notes = h('ul', { class: 'issues' });
    this.fillNotes(model);
    const stepper = model.stepper;
    const last = stepper === undefined || stepper.last;
    this.gate = h('button', {
      type: 'submit',
      class: model.primary ? 'primary' : '',
      text: last ? model.label : PAGE_TEXTS.next,
      data: {
        'focus-key': last ? `submit:${model.name}` : `next:${model.name}`,
      },
    });
    this.reasonNote = undefined;
    const actions = h('div', { class: 'form-actions' }, [
      stepper === undefined
        ? undefined
        : h('button', {
            type: 'button',
            text: PAGE_TEXTS.prev,
            disabled: stepper.first || !model.available,
            data: { 'focus-key': `prev:${model.name}` },
            click: () => this.step(() => this.page()?.stepper?.prev()),
          }),
      this.gate,
    ]);
    const element = h('form', { class: 'form', novalidate: true }, [
      ...(stepper === undefined ? [] : [this.stepperBar(model, stepper)]),
      ...this.views.map((view) => view.element),
      this.notes,
      actions,
    ]);
    this.applyGate(model, last);
    element.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit();
    });
    return element;
  }

  /** Степпер: «Шаг N/M» и чипы шагов — свободный переход к любому. */
  private stepperBar(model: FormModel, stepper: StepperModel): HTMLElement {
    this.chips = stepper.chips.map((chip) =>
      h('button', {
        type: 'button',
        class: 'chip',
        data: {
          'focus-key': ControlIds.stepFocus(model.name, chip.name),
          state: chip.state,
        },
        text: `${STEP_MARKS[chip.state]} ${chip.label}`,
        title: chip.text,
        disabled: !model.available,
        click: () => this.step(() => this.page()?.stepper?.go(chip.name)),
      }),
    );
    this.markCurrent(stepper);
    return h('div', { class: 'stepper' }, [
      h('p', { class: 'step-text', text: stepper.text }),
      h(
        'ol',
        { class: 'steps' },
        this.chips.map((chip) => h('li', {}, [chip])),
      ),
    ]);
  }

  /** `aria-current` и метка состояния чипов — по модели. */
  private markCurrent(stepper: StepperModel): void {
    stepper.chips.forEach((chip, index) => {
      const element = this.chips[index];
      if (element === undefined) return;
      element.dataset.state = chip.state;
      element.textContent = `${STEP_MARKS[chip.state]} ${chip.label}`;
      element.setAttribute('title', chip.text);
      if (chip.name === stepper.current) {
        element.setAttribute('aria-current', 'step');
      } else {
        element.removeAttribute('aria-current');
      }
    });
  }

  private page() {
    return this.spec.frame.pageOf(this.name);
  }

  private fillNotes(model: FormModel): void {
    this.notes?.replaceChildren(
      ...model.issues.map((issue) => h('li', { text: issue })),
    );
  }

  /**
   * Ворота «Отправить» (D-UI-115): с причиной — фокусируемая кнопка с
   * `aria-disabled`, подсказкой и скрытым текстом; без причины и не включена —
   * нативный `disabled`. «Дальше» — те же правила, причина — почему шаг не
   * пройти (`StepperModel.reason`); ворота готовности формы он не ждёт.
   */
  private applyGate(model: FormModel, last: boolean): void {
    const button = this.gate;
    if (button === undefined) return;
    const reason = last ? model.reason : model.stepper?.reason;
    const open = last ? model.enabled : model.available;
    if (reason === undefined) {
      button.removeAttribute('title');
      button.removeAttribute('aria-disabled');
      button.removeAttribute('aria-describedby');
      this.reasonNote?.remove();
      this.reasonNote = undefined;
      if (open) button.removeAttribute('disabled');
      else button.setAttribute('disabled', '');
      return;
    }
    const id = ControlIds.reason(this.spec.name, model.name);
    button.removeAttribute('disabled');
    button.setAttribute('title', reason);
    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('aria-describedby', id);
    if (this.reasonNote === undefined) {
      this.reasonNote = h('span', { class: 'reason', id, text: reason });
      button.after(this.reasonNote);
    } else {
      this.reasonNote.textContent = reason;
    }
  }

  /** Форма ядра изменилась: та же структура — обновить производное, другая — пересобрать. */
  private sync(focus?: string): void {
    const model = this.spec.frame.formOf(this.name);
    if (model === undefined) return;
    if (model.shape !== this.shape) {
      this.rebuild(model, focus);
      return;
    }
    this.refresh(model);
    if (focus !== undefined && this.element !== undefined) {
      this.focusIn(this.element, focus);
    }
  }

  /** Только производное: значение элемента в фокусе и секрет не затрагиваются. */
  private refresh(model: FormModel): void {
    this.fillNotes(model);
    model.fields.forEach((field, index) => {
      this.views[index]?.sync(field);
    });
    const stepper = model.stepper;
    this.applyGate(model, stepper === undefined || stepper.last);
    if (stepper !== undefined) this.markCurrent(stepper);
  }

  /** Другая структура: форма строится заново, фокус и каретка возвращаются по ключу. */
  private rebuild(model: FormModel, focus: string | undefined): void {
    const old = this.element;
    if (old === undefined) return;
    const keeper = new FocusKeeper();
    keeper.capture(old);
    if (focus !== undefined) keeper.want(focus);
    const next = this.assemble(model);
    old.replaceWith(next);
    this.element = next;
    keeper.restore(next);
  }

  private focusIn(target: HTMLElement, key: string): void {
    const keeper = new FocusKeeper();
    keeper.want(key);
    keeper.restore(target);
  }

  /** Ход степпера подписку не будит: форма пересчитывается сама, фокус — в поле шага. */
  private step(move: () => unknown): void {
    move();
    const model = this.spec.frame.formOf(this.name);
    const current = model?.stepper?.current;
    this.sync(
      current === undefined
        ? undefined
        : ControlIds.fieldFocus(this.name, current),
    );
  }

  /** «Отправить»: на последнем шаге и без шагов — отправка, иначе «Дальше». */
  private submit(): void {
    const stepper = this.spec.frame.formOf(this.name)?.stepper;
    if (stepper === undefined || stepper.last) {
      void this.send();
      return;
    }
    this.step(() => this.page()?.stepper?.next());
  }

  private async send(): Promise<void> {
    const { frame, gestures, name: region, redraw, focus } = this.spec;
    const press = frame.press(this.name);
    if (press.kind === 'idle') return;
    if (press.kind === 'blocked') {
      this.sync(press.focus);
      return;
    }
    const outcome = await gestures.submitForm(
      region,
      this.name,
      press.submission,
      this.revision,
    );
    if (outcome === undefined) return;
    frame.settle(this.name, outcome);
    // После успеха форма забыта: курсор — в первое поле новой, следующую запись можно набирать сразу.
    if (
      outcome.kind === 'stayed' ||
      outcome.kind === 'moved' ||
      outcome.kind === 'exited'
    ) {
      const first = this.firstField();
      if (first !== undefined) {
        focus(ControlIds.fieldFocus(this.name, first));
      }
      redraw();
    }
  }

  /** Первое поле формы: первый шаг в шаговом режиме, иначе первое показанное. */
  private firstField(): string | undefined {
    const model = this.spec.frame.formOf(this.name);
    return model?.stepper?.chips[0]?.name ?? model?.fields[0]?.name;
  }
}
