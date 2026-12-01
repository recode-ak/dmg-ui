import { describe, expect, test } from 'bun:test';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  WizardAppDef,
  wizardCalls,
  wizardLoaders,
  wizardViews,
} from '../../testing/wizard-screen.fixture';
import { DialogTraces } from '../dialog/dialog-traces';
import { Conversation } from './conversation';
import type { ConversationSnapshot } from './conversation.types';
import { ConversationInput } from './conversation-input';

// Перенос ревизии цели мастера при подъёме вида (`ConversationInput.rebase`):
// мастер (живой или отложенный из снимка) переносится на новую ревизию, только
// если его цель стояла на прежней (`from`). Ревизия, ушедшая вперёд или
// отставшая от экрана, не трогается: её сводит путь конфликта версий
// (`renew`) или «Продолжить ввод». Экраны — «Заявка» фикстуры мастера.

const A = testUuid(1);

/** Ревизия экземпляра в снимке экрана. */
const Instance = v.object({ revision: v.number() });
const PEER = 'peer-a';

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Беседа на исполнителе с заглушками; `snapshot` — беседа после перезапуска. */
const sceneOf = (
  options: { readonly snapshot?: ConversationSnapshot } = {},
) => {
  const messenger = MemoryMessenger.editing();
  const kit = new RuntimeKit(wizardLoaders(wizardCalls()));
  let requests = 0;
  let epochs = 0;
  let ids = 0;
  const conversation = new Conversation(
    {
      app: WizardAppDef,
      runtime: kit.runtime,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: wizardViews(),
      messenger,
      logger: new MemoryLogger(),
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `ep${String(epochs).padStart(3, '0')}`;
      },
    },
    options.snapshot,
  );
  const head = () => {
    ids += 1;
    return {
      id: `s-${ids}-${options.snapshot === undefined ? 'a' : 'b'}`,
      peer: PEER,
      sender: 'sender-a',
    };
  };
  const latest = (): Shown => {
    const entry = messenger.journal
      .filter(
        (item): item is Shown => item.op === 'sent' || item.op === 'edited',
      )
      .reverse()
      .find((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('сообщений с кнопками нет');
    return entry;
  };
  /** Сбор входа беседы: приватная часть, до `rebase` иначе не добраться. */
  const input = (): ConversationInput => {
    const found: unknown = Reflect.get(conversation, 'input');
    if (!(found instanceof ConversationInput)) {
      throw new Error('у беседы нет сбора входа');
    }
    return found;
  };
  return {
    conversation,
    input,
    enter: (entry: string) =>
      conversation.receive({ ...head(), kind: 'enter', entry }),
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    press: (label: string) => {
      const option = latest().message.options.find((o) => o.label === label);
      if (option === undefined) throw new Error(`нет кнопки «${label}»`);
      return conversation.receive({
        ...head(),
        kind: 'press',
        ref: option.ref,
        press: `p-${ids}`,
      });
    },
    /** Ревизия цели мастера: из снимка беседы, живой он или отложенный. */
    targetRevision: () => conversation.snapshot().draft?.target.revision,
    /** Ревизия экрана, как её видит снимок беседы. */
    screenRevision: () =>
      v.parse(Instance, conversation.snapshot().screen?.instance).revision,
    /** Номер экрана мастера. */
    screen: () => conversation.snapshot().screen?.serial,
  };
};

type Scene = ReturnType<typeof sceneOf>;

/** «Заявка» → «Создать» → название: мастер живой, цель на ревизии экрана. */
const withWizard = async (): Promise<Scene> => {
  const s = sceneOf();
  await s.enter('start');
  await s.press('Создать');
  await s.text('Помыть полы');
  return s;
};

/** Снимок беседы с мастером; ревизия его цели — `revision`. */
const snapshotWith = async (
  revision?: number,
): Promise<ConversationSnapshot> => {
  const first = await withWizard();
  const snapshot = first.conversation.snapshot();
  const { draft } = snapshot;
  if (draft === undefined || revision === undefined) return snapshot;
  return {
    ...snapshot,
    draft: { ...draft, target: { ...draft.target, revision } },
  };
};

describe('ConversationInput.rebase — живой мастер', () => {
  test('цель мастера на `from` — переносится на `to`', async () => {
    const s = await withWizard();
    const at = s.targetRevision();
    const screen = s.screen();

    s.input().rebase(screen ?? 0, at ?? 0, (at ?? 0) + 3);

    expect(s.targetRevision()).toBe((at ?? 0) + 3);
  });

  test('ревизия цели ушла вперёд или отстала от `from` — мастер не переносится', async () => {
    const s = await withWizard();
    const at = s.targetRevision() ?? 0;
    const screen = s.screen() ?? 0;

    s.input().rebase(screen, at + 2, at + 3);
    const ahead = s.targetRevision();
    s.input().rebase(screen, at - 1, at + 3);
    const behind = s.targetRevision();

    expect(ahead).toBe(at);
    expect(behind).toBe(at);
  });

  test('другой экран — мастер не переносится, даже если ревизия совпала', async () => {
    const s = await withWizard();
    const at = s.targetRevision() ?? 0;
    const screen = s.screen() ?? 0;

    s.input().rebase(screen + 1, at, at + 3);

    expect(s.targetRevision()).toBe(at);
  });
});

describe('ConversationInput.rebase — отложенный мастер снимка беседы', () => {
  test('цель на ревизии экрана снимка — после подъёма и первого сигнала на ревизии нового вида', async () => {
    const snapshot = await snapshotWith();
    const before = snapshot.draft?.target.revision;
    const second = sceneOf({ snapshot });

    await second.text('х');

    expect(before).toBe(v.parse(Instance, snapshot.screen?.instance).revision);
    expect(second.screenRevision()).toBe((before ?? 0) + 1);
    expect(second.targetRevision()).toBe(second.screenRevision());
  });

  test.each([
    ['отстала', 0],
    ['ушла вперёд', 7],
  ])(
    'ревизия цели %s от экрана снимка — после подъёма остаётся прежней',
    async (_, revision) => {
      const snapshot = await snapshotWith(revision);
      const second = sceneOf({ snapshot });

      await second.text('х');

      expect(second.targetRevision()).toBe(revision);
    },
  );

  test('отложенный мастер до сигнала: `rebase` с чужим `from` ревизию не меняет, со своим — меняет', async () => {
    const snapshot = await snapshotWith();
    const at = snapshot.draft?.target.revision ?? 0;
    const screen = snapshot.screen?.serial ?? 0;
    const second = sceneOf({ snapshot });

    second.input().rebase(screen, at + 2, at + 5);
    const foreign = second.targetRevision();
    second.input().rebase(screen, at, at + 5);

    expect(foreign).toBe(at);
    expect(second.targetRevision()).toBe(at + 5);
  });
});
