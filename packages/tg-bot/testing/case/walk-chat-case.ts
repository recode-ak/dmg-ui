import type { BotChatLine } from '../bot-api/memory-bot-api.types';
import type { ChatCase, ChatStep, ChatText, ChatWalk } from './chat-case.types';
import { ChatCaseSchema } from './chat-case-schema';
import { ChatTranscript } from './chat-transcript';
import type { ChatWalkHost, ChatWalkPerson } from './walk-chat-case.types';

/** Фрагменты ожидания списком. */
const list = (value: ChatText | undefined): readonly string[] =>
  value === undefined ? [] : typeof value === 'string' ? [value] : value;

/** В сообщении есть кнопка с подписью `label` (и кнопка-ссылка). */
const hasButton = (line: BotChatLine, label: string): boolean =>
  line.keyboard.some((row) => row.some((button) => button.text === label));

/**
 * Прогон кейса в мире (D-UI-210): разбор схемой и сверка людей до первого
 * шага; шаг — действие (`path` — вход и нажатия одним шагом, `manual` —
 * пометка в подписи), затем ожидания по сообщениям чата `to ?? who`,
 * пришедшим или исправленным после шага, и ответу на нажатие действующего.
 * Первая неудача — исключение с номером шага, подписью и тем, что пришло;
 * итог — стенограмма мира с заголовком кейса.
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
  for (const [index, step] of chatCase.steps.entries()) {
    // Шаг часов без `to` чат не сверяет: ожиданий у него нет (схема).
    const key = step.to ?? step.who;
    const target = key === undefined ? undefined : host.person(key);
    const before = new Map(
      (target?.lines() ?? []).map((line) => [line.message_id, line.edits]),
    );
    await perform(host, step);
    const arrived = (target?.lines() ?? []).filter(
      (line) => before.get(line.message_id) !== line.edits,
    );
    const failures = [
      ...check(step, arrived),
      ...toast(
        step,
        step.who === undefined ? undefined : host.person(step.who),
      ),
    ];
    if (failures.length > 0) {
      const seen =
        arrived.length > 0
          ? arrived.map((line) => ChatTranscript.inline(line)).join(' | ')
          : 'ничего';
      throw new Error(
        `ChatCase «${chatCase.title}», шаг ${index + 1} (${host.label()}): ${failures.join('; ')}. Пришло в чат ${target?.data.name}: ${seen}`,
      );
    }
  }
  return {
    transcript: `# ${chatCase.title}, версия ${chatCase.version}\n\n${host.transcript()}`,
  };
};

/** Действие шага; `manual` — пометка в подписи шага. */
const perform = async (host: ChatWalkHost, step: ChatStep): Promise<void> => {
  if (step.clock !== undefined) {
    await host.clock(step.clock);
    return;
  }
  const person = host.person(step.who);
  if (step.path !== undefined) {
    const [entry, ...presses] = step.path;
    const route = step.path.map((item) => `«${item}»`).join(' → ');
    await host.group(`${person.data.name} идёт: ${route}`, async () => {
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
  if (step.manual !== undefined) host.annotate(` (вручную: ${step.manual})`);
};

/** Ожидания по чату: что не сошлось. */
const check = (step: ChatStep, arrived: readonly BotChatLine[]): string[] => {
  const texts = (fragment: string) =>
    arrived.some((line) => line.text.includes(fragment));
  const buttons = (label: string) =>
    arrived.some((line) => hasButton(line, label));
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
