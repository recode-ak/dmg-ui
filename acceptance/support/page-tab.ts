import type { ActionOutcome, LocalOutcome } from 'dmg-ui';
import { ExampleUiSetDef } from 'dmg-ui/example';
import {
  type ModuleRegion,
  type PageClient,
  PageFormModel,
  type PageRegionName,
  type PageWire,
  type ViewSource,
} from 'dmg-ui/web-ui';
import * as v from 'valibot';

/** Область основной вкладки: данные вида со списком задач. */
const TasksData = v.object({
  tasks: v.array(v.object({ uuid: v.string(), title: v.string() })),
});

/**
 * Вкладка человека на странице приёмки: клиент на проводе в памяти. Даёт
 * то, что человек видит в основной области: формы с доступностью и
 * причиной, поля действий, названия задач списка.
 */
export class PageTab {
  /** Модель форм у каждой области своя и живёт с вкладкой: введённое и ключ черновика переживают чтение форм. */
  private readonly models = new Map<
    PageRegionName,
    { model: PageFormModel; source: ViewSource<ModuleRegion> }
  >();

  constructor(
    readonly client: PageClient,
    readonly wire: PageWire,
  ) {}

  private model(region: PageRegionName) {
    const known = this.models.get(region);
    if (known !== undefined) return known;
    const model = new PageFormModel(ExampleUiSetDef);
    const created = { model, source: model.source(this.client.source(region)) };
    this.models.set(region, created);
    return created;
  }

  /** Формы области (по умолчанию основной): `available` и причина `reason`. */
  forms(region: PageRegionName = 'main') {
    return this.model(region).source.get().forms.forms;
  }

  form(name: string, region: PageRegionName = 'main') {
    return this.forms(region).find((form) => form.name === name);
  }

  /** Исход действия — в форму `name` области (замечания, забвение). */
  settle(
    name: string,
    outcome: ActionOutcome | LocalOutcome,
    region: PageRegionName = 'main',
  ): void {
    const page = this.form(name, region);
    if (page !== undefined) this.model(region).model.settle(page, outcome);
  }

  /** Значение варианта задачи (`uuid`) по названию из данных вида области: клиент вход не приводит. */
  taskId(title: string, region: PageRegionName = 'main'): string {
    const { tasks } = v.parse(TasksData, this.client.region(region).view?.data);
    const task = tasks.find((candidate) => candidate.title === title);
    if (task === undefined) throw new Error(`нет задачи ${title}`);
    return task.uuid;
  }

  /** Поле `name` действия `action` в виде основной области. */
  field(action: string, name: string) {
    return this.client
      .region('main')
      .view?.actions.find((a) => a.name === action)
      ?.fields.find((f) => f.name === name);
  }

  /** Названия задач в данных вида основной области. */
  titles(): string[] {
    return v
      .parse(TasksData, this.client.region('main').view?.data)
      .tasks.map((task) => task.title);
  }
}
