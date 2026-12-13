import { describe, expect, test } from 'bun:test';
import { type AnyUseCaseDef, F } from 'dmg-core';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import * as v from 'valibot';
import { type ArchReport, UiScene } from '../../../testing/ui-arch';
import type {
  NotificationSpec,
  RecipientsSpec,
} from '../../manifest/notification-def';
import { PlugShow } from '../../manifest/plug-show';
import type { AnyScreenDef } from '../../manifest/screen-def';

// UI-41 (D-UI-143): у уведомления в место (`recipients.from: 'place'`) пуст
// `links` — ссылки уведомления человеку ведут в его личный диалог, у места
// такого диалога нет, — а
// каждый UC из `reads` вызывается системой и потому имеет `system` в
// `callers`. Правило смотрит только уведомления в место: у людей `links` и
// чтение от имени получателя штатные. Тексты — по образцу UI-18:
// `UI-41: уведомление <id>: …`, без данных.

const HEAD = 'UI-41: уведомление miniUi/todo/n: ';

const PLACE: RecipientsSpec = {
  from: 'place',
  uc: GetTaskUcDef,
  input: { taskId: 'taskId' },
  place: { community: 'community', topic: 'topic' },
};

const TARGET = UiScene.screen('target');

/** Строки UI-41 для уведомления с заданными получателями, чтением и ссылками. */
const lines = (
  over: Partial<NotificationSpec>,
  screens: readonly AnyScreenDef[] = [TARGET],
) => {
  const n = UiScene.notification('n', { recipients: PLACE, ...over });
  const scene = new UiScene({
    screens: [...screens],
    stories: [UiScene.story('s', screens)],
    notifications: [n],
  });
  return scene.report();
};

/** Строки правил, кроме UI-11: у сцены без экранов все `visible` UC не вызваны — шум, не предмет теста. */
const others = (report: ArchReport) =>
  report.lines.filter(
    (line) => /^[A-Z]+-\d+: /.test(line) && !line.startsWith('UI-11: '),
  );

const reads = (...ucs: readonly AnyUseCaseDef[]) => ({ reads: ucs });

describe('UI-41: уведомление в место без ссылок и с системным чтением', () => {
  test('без нарушения: ссылок нет, чтение — UC с system; других нарушений граф не даёт', () => {
    const report = lines(reads(GetTaskAssigneeUcDef));

    expect(report.rule('UI-41')).toEqual([]);
    expect(others(report)).toEqual([]);
  });

  test('без нарушения: чтения нет вовсе', () => {
    const report = lines(reads());

    expect(report.rule('UI-41')).toEqual([]);
    expect(others(report)).toEqual([]);
  });

  test('нарушение: у уведомления есть ссылка — строка с экраном-целью', () => {
    const report = lines({
      ...reads(GetTaskAssigneeUcDef),
      links: () => [TARGET],
    });
    const [line, ...rest] = report.rule('UI-41');

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('miniUi/todo/target');
  });

  test('нарушение: UC чтения без system в callers — строка с UC', () => {
    const report = lines(reads(ListTasksUcDef));
    const [line, ...rest] = report.rule('UI-41');

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('listTasks');
  });

  test('нарушение: ссылка и чтение без system — по строке на каждое', () => {
    const found = lines({
      ...reads(ListTasksUcDef),
      links: () => [TARGET],
    }).rule('UI-41');

    expect(found).toHaveLength(2);
    for (const line of found) expect(line).toStartWith(HEAD);
  });

  test('нарушение: из двух UC чтения без system только один — строка о нём', () => {
    const found = lines(reads(GetTaskAssigneeUcDef, ListTasksUcDef)).rule(
      'UI-41',
    );

    expect(found).toHaveLength(1);
    expect(found[0]).toContain('listTasks');
    expect(found[0]).not.toContain('getTaskAssignee');
  });
});

describe('UI-41: в data уведомления в место нет помеченных полей', () => {
  test('нарушение: поле с F.sensitive — строка с путём поля', () => {
    const report = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({
        name: v.string(),
        code: F.sensitive(v.string()),
      }),
    });
    const [line, ...rest] = report.rule('UI-41');

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('code');
    expect(line).toContain('F.sensitive');
  });

  test('нарушение: поле с F.secret — строка с путём поля', () => {
    const report = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({ contact: F.secret(v.string()) }),
    });
    const [line, ...rest] = report.rule('UI-41');

    expect(rest).toEqual([]);
    expect(line).toStartWith(HEAD);
    expect(line).toContain('contact');
    expect(line).toContain('F.secret');
  });

  test('нарушение: поле внутри объекта — путь через точку', () => {
    const report = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({
        person: v.object({ mail: F.sensitive(v.string()) }),
      }),
    });
    const [line, ...rest] = report.rule('UI-41');

    expect(rest).toEqual([]);
    expect(line).toContain('person.mail');
  });

  test('F.secret ставит и sensitive, и secret — строка о поле одна, секретом', () => {
    const found = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({ contact: F.secret(v.string()) }),
    }).rule('UI-41');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain('contact');
    expect(found[0]).toContain('F.secret');
    expect(found[0]).not.toContain('F.sensitive');
  });

  test.each([
    ['под v.nullable', (entry: v.GenericSchema) => v.nullable(entry)],
    ['под v.nullish', (entry: v.GenericSchema) => v.nullish(entry)],
  ])('%s: помеченная ветка anyOf — строка о поле', (_, wrap) => {
    const found = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({ code: wrap(F.sensitive(v.string())) }),
    }).rule('UI-41');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain('code');
    expect(found[0]).toContain('F.sensitive');
  });

  test('поле внутри v.union: метка хоть в одной ветке — строка о поле', () => {
    const found = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({
        person: v.union([
          v.object({ name: v.string(), mail: F.sensitive(v.string()) }),
          v.object({ name: v.string() }),
        ]),
      }),
    }).rule('UI-41');

    expect(found).toHaveLength(1);
    expect(found[0]).toContain('person.mail');
  });

  test('без нарушения: метки нет — правило молчит', () => {
    const report = lines({
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({ name: v.string() }),
    });

    expect(report.rule('UI-41')).toEqual([]);
    expect(others(report)).toEqual([]);
  });

  test('без нарушения: у уведомления человеку метка допустима — правило молчит', () => {
    const report = lines({
      recipients: { from: 'payload', fields: ['assigneeId'] },
      ...reads(GetTaskAssigneeUcDef),
      data: v.object({ code: F.sensitive(v.string()) }),
    });

    expect(report.rule('UI-41')).toEqual([]);
  });
});

describe('UI-41: уведомления людей правило не касается', () => {
  test('получатели из payload: ссылка и чтение без system — UI-41 молчит', () => {
    const report = lines({
      recipients: { from: 'payload', fields: ['assigneeId'] },
      ...reads(ListTasksUcDef),
      links: () => [TARGET],
    });

    expect(report.rule('UI-41')).toEqual([]);
    expect(others(report)).toEqual([]);
  });

  test('получатели из query: ссылка и чтение без system — UI-41 молчит', () => {
    const report = lines({
      recipients: {
        from: 'query',
        uc: GetTaskUcDef,
        input: { taskId: 'taskId' },
        fields: ['ownerId'],
      },
      ...reads(ListTasksUcDef),
      links: () => [TARGET],
    });

    expect(report.rule('UI-41')).toEqual([]);
    expect(others(report)).toEqual([]);
  });
});

describe('UI-41: у уведомления в место нет мест вкладов', () => {
  const socket = UiScene.socket();

  /** Строки UI-41 у уведомления с получателями `recipients` и местом вклада. */
  const socketLines = (recipients: RecipientsSpec) =>
    new UiScene({
      screens: [],
      notifications: [
        UiScene.notification('n', {
          recipients,
          ...reads(GetTaskAssigneeUcDef),
          data: v.object({ part: v.optional(PlugShow.schema(socket)) }),
          sockets: [{ socket, at: 'part' }],
        }),
      ],
      sockets: [socket],
      entries: {},
    })
      .report()
      .rule('UI-41');

  test('нарушение: место на уведомлении в место — строка с местом', () => {
    expect(socketLines(PLACE)).toEqual([
      `${HEAD}место miniUi/todo/part у уведомления в место`,
    ]);
  });

  test('уведомление человеку с местом — UI-41 молчит', () => {
    expect(
      socketLines({
        from: 'query',
        uc: GetTaskUcDef,
        input: { taskId: 'taskId' },
        fields: ['ownerId'],
      }),
    ).toEqual([]);
  });
});
