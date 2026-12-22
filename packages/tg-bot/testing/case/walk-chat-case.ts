import type { BotChatLine } from '../bot-api/memory-bot-api.types';
import type { ChatCase, ChatStep, ChatText, ChatWalk } from './chat-case.types';
import { ChatCaseSchema } from './chat-case-schema';
import { ChatLabel } from './chat-label';
import { ChatStepLabel } from './chat-step-label';
import { ChatTranscript } from './chat-transcript';
import type { ChatWalkHost, ChatWalkPerson } from './walk-chat-case.types';

/** Фрагменты ожидания списком. */
const list = (value: ChatText | undefined): readonly string[] =>
  value === undefined ? [] : typeof value === 'string' ? [value] : value;

/** Текст и клавиатура сообщения до шага — по ним видно, что шаг изменил. */
type Seen = { readonly text: string; readonly keyboard: string };

/** В сообщении есть кнопка с подписью `label` без эмодзи (и кнопка-ссылка) — как на панели. */
const hasButton = (line: BotChatLine, label: string): boolean =>
  line.keyboard.some((row) =>
    row.some((button) => ChatLabel.same(button.text, label)),
  );

/**
 * Прогон кейса в мире (D-UI-210): разбор схемой и сверка людей до первого
 * шага; шаг — действие, затем ожидания по чату `to ?? who` (текстовые — по
 * новому тексту, кнопочные — по новой клавиатуре) и ответу действующему.
 * Первая неудача (и действия) — исключение с номером шага, подписью и тем,
 * что пришло; итог — стенограмма прогона с заголовком кейса.
 */
export const walkChatCase = async (
  host: ChatWalkHost,
  value: ChatCase,
): Promise<ChatWalk> => {
  const chatCase = ChatCaseSchema.parse(value);
  chatCase.steps.forEach((step, index) => {
    for (const key of [step.who, step.to]) {
      if (key !== undefined && !host.has(key)) {
        throw new Error(
          `ChatCase «${chatCase.title}»: шаг ${index + 1}: человека «${key}» нет в persons`,
        );
      }
    }
  });
  const from = host.steps();
  for (const [index, step] of chatCase.steps.entries()) {
    // Шаг часов без `to` чат не сверяет: ожиданий у него нет (схема).
    const key = step.to ?? step.who;
    const target = key === undefined ? undefined : host.person(key);
    const before = new Map<number, Seen>(
      (target?.lines() ?? []).map((line) => [line.message_id, seen(line)]),
    );
    let failures: string[];
    let cause: unknown;
    try {
      await perform(host, step);
      failures = [];
    } catch (error) {
      failures = [error instanceof Error ? error.message : String(error)];
      cause = error;
    }
    const lines = target?.lines() ?? [];
    const changed = (part: keyof Seen) =>
      lines.filter(
        (line) => before.get(line.message_id)?.[part] !== seen(line)[part],
      );
    const texts = changed('text');
    const keyboards = changed('keyboard');
    if (failures.length === 0) {
      failures = [
        ...check(step, texts, keyboards),
        ...toast(
          step,
          step.who === undefined ? undefined : host.person(step.who),
        ),
      ];
    }
    if (failures.length > 0) {
      const arrived = lines.filter(
        (line) => texts.includes(line) || keyboards.includes(line),
      );
      const shown =
        arrived.length > 0
          ? arrived
              .map(
                (line) =>
                  `${ChatTranscript.inline(line)}${texts.includes(line) ? '' : keysMark(line.keyboard.length)}`,
              )
              .join(' | ')
          : 'ничего';
      // Шаг часов без `to` чат не сверяет: «пришло» не к кому — только сбой.
      const tail =
        target === undefined
          ? ''
          : `. Пришло в чат ${target.data.name}: ${shown}`;
      throw new Error(
        `ChatCase «${chatCase.title}», шаг ${index + 1} (${host.label()}): ${failures.join('; ')}${tail}`,
        cause === undefined ? undefined : { cause },
      );
    }
  }
  return {
    transcript: `# ${chatCase.title}, версия ${chatCase.version}\n\n${host.transcript(from)}`,
  };
};

/** Пометка сообщения, у которого сменилась только клавиатура: новые кнопки или снятые. */
const keysMark = (rows: number): string =>
  rows === 0 ? ' (кнопки сняты)' : ' (только кнопки)';

/** Действие шага; `manual` — пометка в подписи шага. */
const perform = async (host: ChatWalkHost, step: ChatStep): Promise<void> => {
  if (step.clock !== undefined) {
    await host.clock(step.clock);
    return;
  }
  const person = host.person(step.who);
  if (step.path !== undefined) {
    const [entry, ...presses] = step.path;
    const label = ChatStepLabel.path(person.data.name, step.path);
    await host.group(label, async () => {
      await person.say(entry);
      for (const label of presses) await person.press(label);
    });
  } else if (step.pressIn !== undefined) {
    await person.pressIn(...step.pressIn);
  } else if (step.press !== undefined) {
    await person.press(step.press);
  } else {
    await person.say(step.say as string);
  }
  if (step.manual !== undefined)
    host.annotate(ChatStepLabel.manual(step.manual));
};

/** Что видно у сообщения: текст и клавиатура строкой. */
const seen = (line: BotChatLine): Seen => ({
  text: line.text,
  keyboard: JSON.stringify(line.keyboard),
});

/**
 * Ожидания по чату: текстовые — по новым сообщениям и с изменённым текстом,
 * кнопочные — по новым и с изменённой клавиатурой. Что не сошлось.
 */
const check = (
  step: ChatStep,
  changedTexts: readonly BotChatLine[],
  changedKeyboards: readonly BotChatLine[],
): string[] => {
  const texts = (fragment: string) =>
    changedTexts.some((line) => line.text.includes(fragment));
  const buttons = (label: string) =>
    changedKeyboards.some((line) => hasButton(line, label));
  return [
    ...list(step.expect).flatMap((f) => (texts(f) ? [] : [`нет «${f}»`])),
    ...list(step.until).flatMap((f) =>
      texts(f) ? [] : [`не дождались «${f}»`],
    ),
    ...list(step.absent).flatMap((f) => (texts(f) ? [`есть «${f}»`] : [])),
    ...list(step.expectBtn).flatMap((l) =>
      buttons(l) ? [] : [`нет кнопки «${l}»`],
    ),
    ...list(step.absentBtn).flatMap((l) =>
      buttons(l) ? [`есть кнопка «${l}»`] : [],
    ),
  ];
};

/** Ответ на нажатие действующего: что не сошлось. */
const toast = (
  step: ChatStep,
  person: ChatWalkPerson | undefined,
): string[] => {
  if (step.toast === undefined || person === undefined) return [];
  let answer: string | undefined;
  try {
    answer = person.answer();
  } catch {
    return ['ответа на нажатие нет'];
  }
  return answer?.includes(step.toast) === true
    ? []
    : [`ответ на нажатие без «${step.toast}»`];
};
