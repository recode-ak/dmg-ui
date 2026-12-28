// bun work/works/2026-12-28-package-screens/probes/single-field-note.ts — что показывает мастер из одного поля после отказа с полем и без
import { ActionInput, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { WizardReplies } from '../../../../packages/chat-ui/src/conversation/wizard-replies';
import { PlainText } from '../../../../packages/chat-ui/src/message/plain-text';
import { Wizard } from '../../../../packages/chat-ui/src/wizard/wizard';
import { MemoryMessenger } from '../../../../packages/chat-ui/testing';
import {
  ADDRESS,
  fieldsOf,
  PLACE,
  target,
} from '../../../../packages/chat-ui/testing/wizard-form.fixture';

let n = 0;
const issuer = {
  option: (label: string) => ({ ref: `r${++n}`, label }),
} as never;
const show = (w: Wizard, t: string) => {
  const m = new WizardReplies(
    issuer,
    MemoryMessenger.editing().capabilities,
  ).step(w, PLACE);
  console.log(
    `--- ${t}\n${PlainText.of(m.text)}\n[${m.options.map((o) => o.label).join('] [')}]  cursor=${JSON.stringify(w.cursor())}`,
  );
};
const run = (field: string | undefined) => {
  const input = new ActionInput(
    v.object({
      reason: v.pipe(v.string(), v.minLength(3), v.title('Причина отказа')),
    }),
  );
  const form = InputForm.of(input, {
    fields: fieldsOf(input, {}),
    timeZone: 'Asia/Almaty',
    requestIds: () => 'form-1',
  } as never);
  const w = Wizard.start(1, 1, ADDRESS, target('jumpTo'), form);
  show(w, 'вопрос');
  console.log('ход', w.answer('Уезжаю до пятницы'));
  w.reject({
    issues: [
      { ...(field ? { field } : {}), text: 'Задачи временно недоступны.' },
    ],
  });
  show(w, `отказ, поле=${field}`);
  console.log(
    'новый текст',
    w.answer('Другая причина'),
    'отправка',
    JSON.stringify(w.submit()),
  );
  if (!field) {
    console.log('пред.', w.prev());
    show(w, 'после Пред.');
    console.log(
      'текст',
      w.answer('Другая причина'),
      JSON.stringify(w.submit()),
    );
  }
};
run('reason');
run(undefined);
