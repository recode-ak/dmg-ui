import { join } from 'node:path';
import { type Command, type OutputOf, Trace } from 'dmg-core';
import {
  AssignTaskUcDef,
  CompleteTaskUcDef,
  CreateTaskUcDef,
  ExampleApp,
  TodoModuleDef,
} from 'dmg-core/testing/example';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { DEMO_TASKS } from './demo-tasks.const';
import type { DemoTasksSpec } from './demo-tasks.types';

const DAY_MS = 86_400_000;

/**
 * Учебные задачи для каталога, где задач ещё нет: командами учебного
 * приложения от имени людей, с часами, переведёнными на прошедшие дни. Есть
 * `tasks.json` — каталог не трогается.
 */
export class DemoTasks {
  private readonly app: ExampleApp;
  private readonly now: number;
  private at: number;

  private constructor(spec: DemoTasksSpec) {
    this.now = spec.now();
    this.at = this.now;
    this.app = new ExampleApp(
      {
        mode: 'test',
        dataDir: spec.dataDir,
        users: EXAMPLE_PEOPLE.map((person) => person.uuid),
      },
      { logger: spec.logger, clock: () => this.at },
    );
  }

  static async seed(spec: DemoTasksSpec): Promise<void> {
    if (await Bun.file(join(spec.dataDir, 'tasks.json')).exists()) return;
    await new DemoTasks(spec).run();
  }

  private async run(): Promise<void> {
    for (const task of DEMO_TASKS) {
      this.turn(task.added);
      const { taskId } = await this.call(
        task.by,
        CreateTaskUcDef.command({ title: task.title }),
      );
      if ('to' in task) {
        const assigneeId = this.uuidOf(task.to);
        await this.call(
          task.by,
          AssignTaskUcDef.command({ taskId, assigneeId }),
        );
      }
      if ('done' in task) {
        this.turn(task.done);
        await this.call(task.by, CompleteTaskUcDef.command({ taskId }));
      }
    }
  }

  private turn(daysAgo: number): void {
    this.at = this.now - daysAgo * DAY_MS;
  }

  /** Команда `todo` от имени человека; отказ — дефект учебных данных. */
  private async call<D extends (typeof TodoModuleDef)['useCases'][number]>(
    by: string,
    command: Command<D>,
  ): Promise<OutputOf<D>> {
    const trace = Trace.fromRequest({
      requestId: crypto.randomUUID(),
      channel: { name: 'seed' },
    });
    const caller = await this.app.callers.resolve(this.uuidOf(by), trace);
    if (!caller.ok) throw new Error(`Учебные задачи: ${caller.error.code}`);
    const done = await this.app.api.dispatch(
      TodoModuleDef,
      command,
      caller.value,
      trace,
    );
    if (!done.ok) {
      throw new Error(`Учебные задачи: ${command.uc} — ${done.error.code}`);
    }
    return done.value;
  }

  private uuidOf(key: string): string {
    const person = EXAMPLE_PEOPLE.find((found) => found.key === key);
    if (person === undefined) throw new Error(`Нет учебного человека ${key}`);
    return person.uuid;
  }
}
