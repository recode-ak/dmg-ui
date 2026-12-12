import { err, ok, type Result } from 'dmg-core';
import { ENV_NAMES } from './runner-env.const';
import type {
  LogLevel,
  RunnerEnvError,
  RunnerEnvValue,
} from './runner-env.types';

/**
 * Разбор переменных окружения примера (D-UI-68). Сам окружение не читает
 * (ARC-09): переменные передаёт `main.ts`. Тексты отказов называют переменную,
 * но не повторяют значений (токен, id людей).
 */
export class RunnerEnv {
  protected static readonly LEVELS: readonly LogLevel[] = [
    'debug',
    'info',
    'warn',
    'error',
  ];

  protected static readonly MAX_USERS = 2;

  protected constructor(
    protected readonly input: Readonly<Record<string, string | undefined>>,
  ) {}

  static read(
    input: Readonly<Record<string, string | undefined>>,
  ): Result<RunnerEnvValue, RunnerEnvError> {
    return new RunnerEnv(input).parse();
  }

  protected parse(): Result<RunnerEnvValue, RunnerEnvError> {
    const token = this.optional(ENV_NAMES.token);
    if (token === undefined) return this.refuse(ENV_NAMES.token, 'не задана');

    const users = this.users();
    if (!users.ok) return users;

    const logLevel = this.logLevel();
    if (!logLevel.ok) return logLevel;

    const tracePath = this.optional(ENV_NAMES.trace);
    const dataDir = this.optional(ENV_NAMES.data);
    return ok({
      token,
      users: users.value,
      logLevel: logLevel.value,
      ...(tracePath !== undefined ? { tracePath } : {}),
      ...(dataDir !== undefined ? { dataDir } : {}),
    });
  }

  /** Пустая строка — как не заданная. */
  protected optional(name: string): string | undefined {
    const value = this.input[name];
    return value === undefined || value === '' ? undefined : value;
  }

  protected users(): Result<number[], RunnerEnvError> {
    const name = ENV_NAMES.users;
    const raw = this.optional(name);
    if (raw === undefined) return this.refuse(name, 'не задана');

    const ids: number[] = [];
    for (const part of raw.split(',')) {
      const id = RunnerEnv.toId(part.trim());
      if (id === undefined) {
        return this.refuse(name, 'каждый id — положительное целое число');
      }
      ids.push(id);
    }
    if (ids.length > RunnerEnv.MAX_USERS) {
      return this.refuse(
        name,
        `допускается не больше ${RunnerEnv.MAX_USERS} id`,
      );
    }
    if (new Set(ids).size !== ids.length) {
      return this.refuse(name, 'id не должны повторяться');
    }
    return ok(ids);
  }

  protected logLevel(): Result<LogLevel, RunnerEnvError> {
    const raw = this.optional(ENV_NAMES.log);
    if (raw === undefined) return ok('info');
    const level = RunnerEnv.LEVELS.find((candidate) => candidate === raw);
    return level
      ? ok(level)
      : this.refuse(
          ENV_NAMES.log,
          `допустимые значения: ${RunnerEnv.LEVELS.join(', ')}`,
        );
  }

  protected static toId(text: string): number | undefined {
    if (!/^\d+$/.test(text)) return undefined;
    const id = Number(text);
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
  }

  protected refuse(
    variable: string,
    reason: string,
  ): Result<never, RunnerEnvError> {
    return err({ variable, text: `${variable}: ${reason}` });
  }
}
