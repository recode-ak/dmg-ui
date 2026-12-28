// bun work/works/2026-12-28-package-screens/probes/after-plug-chat.ts — что видит человек в чате после решения вклада: afterPlug и отказ
import { ErrorDef, err, ok } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import {
  CompleteTasksUcDef,
  ExampleAppDef,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  type AfterPlugContext,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  type LoadContext,
  PlugShow,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { Conversation } from '../../../../packages/chat-ui/src/conversation/conversation';
import { DIALOG_CHANNEL } from '../../../../packages/chat-ui/src/dialog/dialog-channel.const';
import { DialogTraces } from '../../../../packages/chat-ui/src/dialog/dialog-traces';
import { PlainText } from '../../../../packages/chat-ui/src/message/plain-text';
import { AppChatViews } from '../../../../packages/chat-ui/src/view/app-chat-views';
import { ChatViews } from '../../../../packages/chat-ui/src/view/chat-views';
import { ScreenPresenter } from '../../../../packages/chat-ui/src/view/screen-presenter';
import { MemoryMessenger } from '../../../../packages/chat-ui/testing';
import {
  ConsumerUiModuleDef,
  SECTION_OWNER,
  SectionSocketDef,
  TasksPlugCode,
  TasksPlugDef,
} from '../../../../packages/core/testing/ui-plug.fixture';

const CaseScreenDef = ScreenDef.define({
  name: 'case',
  label: 'Дело',
  description: 'Дело, которое ждёт решения.',
  params: v.strictObject({ step: v.number() }),
  reads: [],
  data: v.object({
    title: v.string(),
    sections: v.array(PlugShow.schema(SectionSocketDef)),
  }),
  sockets: [{ socket: SectionSocketDef, at: 'sections' }],
});
type Case = typeof CaseScreenDef;

const module = UiModuleDef.define({
  name: 'cases',
  label: 'Дела',
  description: 'Экран дела.',
  screens: [CaseScreenDef],
  stories: [],
  sockets: [SectionSocketDef],
});
const set = UiSetDef.define({
  name: 'casesUi',
  label: 'Дела',
  description: 'Дела.',
  app: ExampleAppDef,
  modules: [module, ConsumerUiModuleDef],
});
const app = UiAppDef.define({
  name: 'casesDialog',
  label: 'Дела',
  description: 'Дела.',
  set,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Дело',
      description: 'Дело из уведомления.',
      address: CaseScreenDef.at({ step: 1 }),
    },
  },
});

class CaseCode extends ScreenCode<Case> {
  override async load({ params, plugs }: LoadContext<Case>) {
    const shows =
      params.step > 2
        ? []
        : await Promise.all(
            plugs
              .keys(SectionSocketDef)
              .map((key) =>
                plugs.show(SectionSocketDef, key, { owner: SECTION_OWNER }),
              ),
          );
    return ok({
      title: params.step > 2 ? 'Ничего не ждёт' : `Дело ${params.step} из 2`,
      sections: shows.filter((show) => show !== undefined),
    } as DataOf<Case>);
  }

  override afterPlug({ params }: AfterPlugContext<Case>) {
    return CaseScreenDef.at({ step: params.step + 1 });
  }
}

const kit = new RuntimeKit(
  AppCodeLoaders.ofSet(set, [
    CodeLoaders.of(module, [
      CodeLoader.screen(CaseScreenDef, async () => new CaseCode()),
    ]),
    CodeLoaders.of(ConsumerUiModuleDef, [
      CodeLoader.plug(TasksPlugDef, async () => new TasksPlugCode()),
    ]),
  ]),
);
const messenger = MemoryMessenger.editing();
let ids = 0;
const conversation = new Conversation({
  app,
  runtime: kit.runtime,
  actions: kit.actions,
  contexts: { context: async () => testRenderContext },
  traces: new DialogTraces(() => `r-${ids}`),
  views: AppChatViews.ofSet(set, [
    ChatViews.of(module, [
      ScreenPresenter.for(CaseScreenDef, (view) => view.data.title),
    ]),
    ChatViews.of(ConsumerUiModuleDef, []),
  ]),
  messenger,
  logger: new MemoryLogger(),
  peer: 'peer-a',
  person: testUuid(1),
  home: 'start',
  requestIds: () => `form-${++ids}`,
  epochs: () => 'ep001',
});
const head = () => ({ id: `s-${++ids}`, peer: 'peer-a', sender: 'a' });
let seen = 0;
const show = (what: string) => {
  console.log(`\n=== ${what}`);
  for (const entry of messenger.journal.slice(seen)) {
    if (entry.op !== 'sent' && entry.op !== 'edited') {
      console.log(`· ${entry.op}`);
      continue;
    }
    console.log(
      `${entry.op === 'sent' ? 'новое' : 'правка прежнего'}: ${PlainText.of(entry.message.text)}\n[${entry.message.options.map((o) => o.label).join('] [')}]`,
    );
  }
  seen = messenger.journal.length;
};
const press = async (at: number) => {
  const last = messenger.journal.findLast(
    (e) =>
      (e.op === 'sent' || e.op === 'edited') && e.message.options.length > 0,
  );
  if (last === undefined || !('message' in last)) throw new Error('кнопок нет');
  const option = last.message.options[at];
  if (option === undefined) throw new Error(`нет кнопки ${at}`);
  await conversation.receive({
    ...head(),
    kind: 'press',
    ref: option.ref,
    press: `p-${ids}`,
  });
  return option.label;
};

await conversation.receive({ ...head(), kind: 'enter', entry: 'start' });
show('человек пришёл из уведомления');
kit.ucs.answer(
  CompleteTasksUcDef,
  err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
);
show(`нажал «${await press(0)}»`);
show(`нажал «${await press(0)}», а решение отказано`);
kit.ucs.answer(CompleteTasksUcDef, ok({}));
show(`нажал «${await press(0)}»`);
show(`нажал «${await press(0)}», решение прошло`);
show(`нажал «${await press(0)}»`);
show(`нажал «${await press(0)}», решение прошло, дел больше нет`);
