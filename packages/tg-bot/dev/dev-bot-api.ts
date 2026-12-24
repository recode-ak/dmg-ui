import type {
  AnswerCallbackQueryParams,
  ApproveChatJoinRequestParams,
  BanChatMemberParams,
  BotApi,
  BotApiResult,
  CreateForumTopicParams,
  DeclineChatJoinRequestParams,
  DeleteForumTopicParams,
  DeleteMessageParams,
  EditForumTopicParams,
  EditMessageReplyMarkupParams,
  EditMessageTextParams,
  MessageEntity,
  SendMessageParams,
  SetMyCommandsParams,
  UnbanChatMemberParams,
} from 'dmg-ui/tg-bot';
import type { DevBotApiSpec } from './dev-bot-api.types';

/**
 * Порт Bot API dev-режима (D-UI-213): сообщение, правка, кнопки, удаление и
 * «печатает» в чате персоны идут в dev-чат; у текста — пометка адресата первой строкой,
 * сущности сдвинуты на её длину в единицах UTF-16. Номер отправленного
 * персоне сообщения — в карту адресатов. Прочие вызовы — как есть.
 */
export class DevBotApi implements BotApi {
  /** Есть, только если есть у обёрнутого порта. */
  declare readonly sendChatAction?: BotApi['sendChatAction'];

  constructor(private readonly spec: DevBotApiSpec) {
    if (spec.api.sendChatAction !== undefined) {
      const send = spec.api.sendChatAction.bind(spec.api);
      this.sendChatAction = (params) => send(this.redirected(params));
    }
  }

  async sendMessage(params: SendMessageParams): Promise<BotApiResult<unknown>> {
    const key = this.spec.keyOf(params.chat_id);
    if (key === undefined) return this.spec.api.sendMessage(params);
    const result = await this.spec.api.sendMessage(this.marked(key, params));
    const sent = DevBotApi.messageId(result);
    if (sent !== undefined) this.spec.sent(sent, key);
    return result;
  }

  editMessageText(
    params: EditMessageTextParams,
  ): Promise<BotApiResult<unknown>> {
    const key = this.spec.keyOf(params.chat_id);
    return this.spec.api.editMessageText(
      key === undefined ? params : this.marked(key, params),
    );
  }

  editMessageReplyMarkup(
    params: EditMessageReplyMarkupParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.editMessageReplyMarkup(this.redirected(params));
  }

  answerCallbackQuery(
    params: AnswerCallbackQueryParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.answerCallbackQuery(params);
  }

  setMyCommands(params: SetMyCommandsParams): Promise<BotApiResult<unknown>> {
    return this.spec.api.setMyCommands(params);
  }

  banChatMember(params: BanChatMemberParams): Promise<BotApiResult<unknown>> {
    return this.spec.api.banChatMember(params);
  }

  unbanChatMember(
    params: UnbanChatMemberParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.unbanChatMember(params);
  }

  approveChatJoinRequest(
    params: ApproveChatJoinRequestParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.approveChatJoinRequest(params);
  }

  declineChatJoinRequest(
    params: DeclineChatJoinRequestParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.declineChatJoinRequest(params);
  }

  createForumTopic(
    params: CreateForumTopicParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.createForumTopic(params);
  }

  editForumTopic(params: EditForumTopicParams): Promise<BotApiResult<unknown>> {
    return this.spec.api.editForumTopic(params);
  }

  deleteForumTopic(
    params: DeleteForumTopicParams,
  ): Promise<BotApiResult<unknown>> {
    return this.spec.api.deleteForumTopic(params);
  }

  deleteMessage(params: DeleteMessageParams): Promise<BotApiResult<unknown>> {
    return this.spec.api.deleteMessage(this.redirected(params));
  }

  /** Чат персоны → dev-чат; другой чат — как есть. */
  private redirected<P extends { readonly chat_id: number }>(params: P): P {
    return this.spec.keyOf(params.chat_id) === undefined
      ? params
      : { ...params, chat_id: this.spec.dev };
  }

  /** dev-чат, пометка адресата первой строкой, сущности — со сдвигом на её длину. */
  private marked<
    P extends {
      readonly chat_id: number;
      readonly text: string;
      readonly entities?: readonly MessageEntity[];
    },
  >(key: string, params: P): P {
    const mark = this.spec.mark(key);
    const { entities, ...rest } = params;
    return {
      ...rest,
      chat_id: this.spec.dev,
      text: `${mark}${params.text}`,
      ...(entities === undefined
        ? {}
        : {
            entities: entities.map((entity) => ({
              ...entity,
              offset: entity.offset + mark.length,
            })),
          }),
    } as P;
  }

  /** `message_id` ответа Bot API об отправленном сообщении; нет — `undefined`. */
  private static messageId(result: BotApiResult<unknown>): number | undefined {
    if (!result.ok || typeof result.result !== 'object') return undefined;
    const id = (result.result as { message_id?: unknown } | null)?.message_id;
    return typeof id === 'number' ? id : undefined;
  }
}
