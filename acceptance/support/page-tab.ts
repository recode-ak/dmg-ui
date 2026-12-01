import type { ActionOutcome, LocalOutcome } from 'dmg-ui';
import { ExampleUiSetDef } from 'dmg-ui/example';
import {
  type PageClient,
  PageFormModel,
  type PageRegionName,
  type PageWire,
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
  /** Модель форм вкладки живёт с ней: введённое и ключ черновика переживают чтение форм. */
  private readonly model = new PageFormModel(ExampleUiSetDef);

  constructor(
    readonly client: PageClient,
    readonly wire: PageWire,
  ) {}

  /** Формы основной области: `available` и причина `reason`. */
  forms() {
    return this.model.of(this.client.region('main')).forms;
  }

  form(name: string) {
    return this.forms().find((form) => form.name === name);
  }

  /** Исход действия — в форму `name` основной области (замечания, забвение). */
  settle(name: string, outcome: ActionOutcome | LocalOutcome): void {
    const page = this.form(name);
    if (page !== undefined) this.model.settle(page, outcome);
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
