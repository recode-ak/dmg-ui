import type { ChatStep } from './chat-case.types';

/**
 * Подпись шага (D-UI-210, D-UI-214) — одна у стенограммы и неудач мира и у
 * панели живого прогона: «Анна пишет «/start»», «Часы +1d». Агент сводит
 * итог панели со стенограммой по номеру и подписи. Файл без импортов
 * значений: панель берёт его в скрипт вкладки как есть.
 */
export class ChatStepLabel {
  private constructor() {}

  static say(name: string, text: string): string {
    return `${name} пишет «${text}»`;
  }

  static press(name: string, label: string): string {
    return `${name} жмёт «${label}»`;
  }

  static pressIn(name: string, text: string, label: string): string {
    return `${name} жмёт «${label}» в сообщении с «${text}»`;
  }

  static path(name: string, items: readonly string[]): string {
    return `${name} идёт: ${items.map((item) => `«${item}»`).join(' → ')}`;
  }

  static clock(shift: string): string {
    return `Часы ${shift}`;
  }

  /** Пометка шага `manual` — в конце подписи. */
  static manual(text: string): string {
    return ` (вручную: ${text})`;
  }

  /** Подпись шага кейса; `name` — имя человека `who` (до шага 0 панели — ключ). */
  static of(step: ChatStep, name: string): string {
    if (step.clock !== undefined) return ChatStepLabel.clock(step.clock);
    const action =
      step.say !== undefined
        ? ChatStepLabel.say(name, step.say)
        : step.press !== undefined
          ? ChatStepLabel.press(name, step.press)
          : step.pressIn !== undefined
            ? ChatStepLabel.pressIn(name, ...step.pressIn)
            : ChatStepLabel.path(name, step.path ?? []);
    return step.manual === undefined
      ? action
      : `${action}${ChatStepLabel.manual(step.manual)}`;
  }
}
