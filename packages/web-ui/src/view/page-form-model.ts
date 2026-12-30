import type {
  ActionOutcome,
  AnyUiSetDef,
  InputForm,
  LocalOutcome,
} from 'dmg-ui';
import type { ModuleRegion, PageForm, PageFormSpec } from './page-form.types';
import { PageFormSets } from './page-form-sets';
import type { PageViewState } from './page-view-state.types';
import { ViewCell } from './view-cell';
import type { ViewSource } from './view-source.types';

/** Бросок слушателя источника соседей не лишает значения и не теряется. */
const rethrow = (error: unknown): void => {
  queueMicrotask(() => {
    throw error;
  });
};

/**
 * Модель формы одной области. Наружу — источник `{ state, forms }`: кроме
 * смены состояния он оповещает о том, чего клиент не знает, — о вводе в живую
 * форму, замечаниях неготовой отправки и исходе (`settle`). Каждый раз — новый
 * объект, одно оповещение на одно событие. Набор форм и его правила —
 * `PageFormSets`: он меняет живые формы, поэтому считается здесь, а не в
 * отрисовке.
 * @see ./page-form-model.test.ts
 */
export class PageFormModel {
  private readonly sets: PageFormSets;
  /** Пересчитать и оповестить; нет — источника ещё нет. */
  private publish: (() => void) | undefined;
  /** Идёт пересчёт или `settle`: формы дёргаются сами, оповещение — после. */
  private busy = false;

  constructor(set: AnyUiSetDef, spec: PageFormSpec = {}) {
    this.sets = new PageFormSets(set, spec, (form) => this.watch(form));
  }

  /**
   * Источник над состоянием области: подписка на неё — одна и на всю жизнь
   * модели, чтобы смена адреса не прошла мимо форм. Модель — на одну область:
   * второй вызов — ошибка программиста.
   */
  source(region: ViewSource<PageViewState>): ViewSource<ModuleRegion> {
    if (this.publish !== undefined) {
      throw new Error('PageFormModel: источник области уже создан');
    }
    let state = region.get();
    const cell = new ViewCell(this.build(state), rethrow);
    const refresh = (next: PageViewState) => {
      state = next;
      cell.set(this.build(next));
    };
    const follow = (next: PageViewState) => {
      if (next !== state) refresh(next);
    };
    this.publish = () => refresh(region.get());
    region.subscribe(follow);
    return {
      get: () => {
        follow(region.get());
        return cell.get();
      },
      subscribe: (listener) => cell.subscribe(listener),
    };
  }

  /** Исход действия — в форму (`PageFormSets.settle`); источник оповестит сам. */
  settle(page: PageForm, outcome: ActionOutcome | LocalOutcome): void {
    this.quietly(() => this.sets.settle(page, outcome));
    this.publish?.();
  }

  /**
   * Забыть живые формы и освободить ключи черновиков; записи не стираются —
   * следующие формы поднимаются из них. Выбросить набранное — `form.reset()`.
   * Новую модель над тем же хранилищем заводят после `forget()` прежней:
   * иначе ключи держит она, и новые формы открываются чистыми.
   */
  forget(): void {
    this.sets.forget();
    this.publish?.();
  }

  private build(state: PageViewState): ModuleRegion {
    return this.quietly(() => ({ state, forms: this.sets.of(state) }));
  }

  private quietly<T>(change: () => T): T {
    const busy = this.busy;
    this.busy = true;
    try {
      return change();
    } finally {
      this.busy = busy;
    }
  }

  /** Форма зовёт слушателя и сразу, внутри подписки, — этот вызов не событие. */
  private watch(form: InputForm): () => void {
    let live = false;
    const stop = form.subscribe(() => {
      if (live && !this.busy) this.publish?.();
    });
    live = true;
    return stop;
  }
}
