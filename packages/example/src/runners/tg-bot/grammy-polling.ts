import { TELEGRAM_ALLOWED_UPDATES } from 'dmg-ui/tg-bot';
import { Bot, GrammyError } from 'grammy';
import { GrammyBotApi } from './grammy-bot-api';
import type {
  BotIdentity,
  GrammyPollingSpec,
  PollingConnection,
  UpdateTarget,
} from './grammy-polling.types';

/**
 * Опрос `getUpdates` на grammy (D-UI-68): `getMe`, подача каждого апдейта
 * одним обработчиком в приёмник, остановка. Порт не открывается: подлинность
 * апдейта держат токен и TLS. `Bot.start` снимает вебхук бота. Обработки
 * апдейтов опрос не ждёт: получение идёт дальше, остановка ждёт начатые.
 * Апдейт подтверждён до конца обработки — падение процесса начатые теряет. Ошибка
 * обработки — запись без токена, текста и контекста.
 */
export class GrammyPolling {
  private readonly bot: Bot;
  private readonly logger: GrammyPollingSpec['logger'];
  /** Начатые и не завершённые обработки апдейтов. */
  private readonly handling = new Set<Promise<void>>();

  constructor(spec: GrammyPollingSpec) {
    this.bot = spec.bot;
    this.logger = spec.logger;
  }

  /** Бот по токену: опрос и порт Bot API на одном клиенте библиотеки; вход библиотеку не импортирует. */
  static connect(
    token: string,
    logger: GrammyPollingSpec['logger'],
  ): PollingConnection {
    const bot = new Bot(token);
    return {
      polling: new GrammyPolling({ bot, logger }),
      api: new GrammyBotApi(bot.api),
    };
  }

  /** Конфликт `getUpdates` (409): на этом токене работает ещё один исполнитель. */
  static isConflict(error: unknown): boolean {
    return error instanceof GrammyError && error.error_code === 409;
  }

  /** Бот по `getMe`: id и имя; сбой запроса — бросок библиотеки. */
  async identify(): Promise<BotIdentity> {
    const me = await this.bot.api.getMe();
    this.bot.botInfo = me;
    return { id: me.id, username: me.username };
  }

  /**
   * Опрос до остановки: разрешается после `stop` или бросает фатальную ошибку
   * (401, 409) — и то и другое после всех начатых обработок.
   */
  async start(target: UpdateTarget): Promise<void> {
    this.bot.use((ctx) => this.take(target, ctx.update));
    try {
      await this.bot.start({ allowed_updates: [...TELEGRAM_ALLOWED_UPDATES] });
    } finally {
      await Promise.all(this.handling);
    }
  }

  /** Останавливает опрос; безопасно без `start` и повторно. */
  async stop(): Promise<void> {
    try {
      await this.bot.stop();
    } catch {
      this.logger.warn('GrammyPolling', 'остановка опроса не подтверждена');
    }
  }

  /**
   * Апдейт — приёмнику в том же ходе, без ожидания: библиотека разбирает пачку
   * по одному, и долгий ответ одному держал бы всех. Порядок апдейтов одного
   * собеседника держит приёмник.
   */
  private take(target: UpdateTarget, update: unknown): void {
    const handled: Promise<void> = (async () => target.receive(update))()
      .catch((error: unknown) => {
        this.logger.error('GrammyPolling', 'сбой обработки апдейта', {
          error: error instanceof Error ? error.name : 'unknown',
        });
      })
      .finally(() => this.handling.delete(handled));
    this.handling.add(handled);
  }
}
