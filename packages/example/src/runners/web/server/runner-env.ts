import { err, ok, type Result } from 'dmg-core';
import { ENV_DEFAULTS, ENV_LIMITS, ENV_NAMES } from './runner-env.const';
import type {
  LogLevel,
  RunnerEnvError,
  RunnerEnvValue,
} from './runner-env.types';

/**
 * Разбор переменных окружения примера. Сам окружение не читает (ARC-09):
 * переменные передаёт `main.ts`. Тексты отказов называют переменную, но не
 * повторяют значений. Пустая строка — как не заданная.
 */
export class RunnerEnv {
  protected static readonly LEVELS: readonly LogLevel[] = [
    'debug',
    'info',
    'warn',
    'error',
  ];

  protected constructor(
    protected readonly input: Readonly<Record<string, string | undefined>>,
  ) {}

  static read(
    input: Readonly<Record<string, string | undefined>>,
  ): Result<RunnerEnvValue, RunnerEnvError> {
    return new RunnerEnv(input).parse();
  }

  protected parse(): Result<RunnerEnvValue, RunnerEnvError> {
    const port = this.integer(
      ENV_NAMES.port,
      ENV_DEFAULTS.port,
      1,
      ENV_LIMITS.portMax,
    );
    if (!port.ok) return port;
    const delayMs = this.integer(
      ENV_NAMES.delay,
      ENV_DEFAULTS.delayMs,
      0,
      ENV_LIMITS.delayMax,
    );
    if (!delayMs.ok) return delayMs;
    const logLevel = this.logLevel();
    if (!logLevel.ok) return logLevel;
    const dataDir = this.optional(ENV_NAMES.data);
    return ok({
      port: port.value,
      delayMs: delayMs.value,
      logLevel: logLevel.value,
      ...(dataDir !== undefined ? { dataDir } : {}),
    });
  }

  protected optional(name: string): string | undefined {
    const value = this.input[name];
    return value === undefined || value === '' ? undefined : value;
  }

  /** Целое число в пределах; не задано — значение по умолчанию. */
  protected integer(
    name: string,
    fallback: number,
    min: number,
    max: number,
  ): Result<number, RunnerEnvError> {
    const raw = this.optional(name);
    if (raw === undefined) return ok(fallback);
    const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
    return value >= min && value <= max
      ? ok(value)
      : this.refuse(name, `целое число от ${min} до ${max}`);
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

  protected refuse(
    variable: string,
    reason: string,
  ): Result<never, RunnerEnvError> {
    return err({ variable, text: `${variable}: ${reason}` });
  }
}
