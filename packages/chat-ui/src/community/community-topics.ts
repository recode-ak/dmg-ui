import { err, ok } from 'dmg-core';
import { TextTrimmer } from '../limit/text-trimmer';
import type {
  CommunityPort,
  Delivery,
  MessengerPort,
  TopicHandle,
} from '../messenger/messenger.types';
import { CommunityLog } from './community-log';
import type {
  CommunityTopicsSpec,
  TopicOperation,
} from './community-topics.types';

const REJECTED = err({ reason: 'rejected' as const });
const UNAVAILABLE: Delivery<never> = err({ reason: 'unavailable' as const });

/**
 * Прямой вызов тем сообщества (D-UI-140): `create`, `rename`, `remove` по
 * ключу домена. Ключ переводится в handle группы `handles`; мессенджер должен
 * объявлять `community.topic` и порт сообщества, иначе — `rejected` и одна
 * запись `error` на класс (дефект сборки виден). Название подгоняется под
 * лимит `TextTrimmer`, пустое после обрезки — `rejected` без вызова порта.
 * Не бросает (ERR-01): бросок порта — `unavailable` и запись `error` с именем
 * ошибки; лог без ключа, handle и названия (ERR-07). Отсева повторов нет:
 * идемпотентность — на вызывающем и на мессенджере.
 *
 * @see community-topics.test.ts
 */
export class CommunityTopics {
  private readonly messenger: MessengerPort;
  private readonly handles: CommunityTopicsSpec['handles'];
  private readonly log: CommunityLog;
  private readonly trimmer: TextTrimmer | undefined;
  /** Дефект сборки уже записан: запись одна на класс, а не на вызов. */
  private reported = false;

  constructor(spec: CommunityTopicsSpec) {
    this.messenger = spec.messenger;
    this.handles = spec.handles;
    this.log = new CommunityLog(spec.logger, spec.messenger.capabilities.name);
    const topic = spec.messenger.capabilities.community.topic;
    this.trimmer =
      topic === undefined ? undefined : new TextTrimmer(topic.title);
  }

  async create(
    community: string,
    title: string,
  ): Promise<Delivery<TopicHandle>> {
    const port = this.port('createTopic');
    if (port === undefined) return REJECTED;
    const name = this.title('createTopic', title);
    if (name === undefined) return REJECTED;
    const group = await this.group('createTopic', community);
    if (!group.ok) return group;
    return this.call('createTopic', () => port.createTopic(group.value, name));
  }

  async rename(
    community: string,
    topic: TopicHandle,
    title: string,
  ): Promise<Delivery<void>> {
    const port = this.port('renameTopic');
    if (port === undefined) return REJECTED;
    const name = this.title('renameTopic', title);
    if (name === undefined) return REJECTED;
    const group = await this.group('renameTopic', community);
    if (!group.ok) return group;
    return this.call('renameTopic', () =>
      port.renameTopic(group.value, topic, name),
    );
  }

  async remove(community: string, topic: TopicHandle): Promise<Delivery<void>> {
    const port = this.port('deleteTopic');
    if (port === undefined) return REJECTED;
    const group = await this.group('deleteTopic', community);
    if (!group.ok) return group;
    return this.call('deleteTopic', () => port.deleteTopic(group.value, topic));
  }

  /** Порт сообщества и лимит названия: нет — `undefined` и одна запись на класс. */
  private port(operation: TopicOperation): CommunityPort | undefined {
    const port = this.messenger.community;
    if (this.trimmer !== undefined && port !== undefined) return port;
    if (!this.reported) {
      this.reported = true;
      this.log.topicUnsupported(
        operation,
        this.trimmer === undefined ? 'capability' : 'port',
      );
    }
    return undefined;
  }

  /** Название по лимиту мессенджера; пустое после обрезки — `undefined`. */
  private title(operation: TopicOperation, raw: string): string | undefined {
    if (this.trimmer === undefined) return undefined;
    const trimmed = this.trimmer.trimString(raw);
    if (trimmed.trim() === '') {
      this.log.topicSkipped(operation, 'empty');
      return undefined;
    }
    if (trimmed !== raw) this.log.topicTrimmed(operation);
    return trimmed;
  }

  /** Handle группы по ключу; бросок перевода — `unavailable`, нет handle — `rejected`. */
  private async group(
    operation: TopicOperation,
    key: string,
  ): Promise<Delivery<string>> {
    let handle: string | undefined;
    try {
      handle = await this.handles(key);
    } catch (error) {
      this.log.topicLookupFailed(operation, error);
      return UNAVAILABLE;
    }
    if (handle === undefined || handle === '') {
      this.log.topicSkipped(operation, 'noHandle');
      return REJECTED;
    }
    return ok(handle);
  }

  /** Вызов порта: бросок — `unavailable` и запись `error` с операцией и именем ошибки. */
  private async call<T>(
    operation: TopicOperation,
    act: () => Promise<Delivery<T>>,
  ): Promise<Delivery<T>> {
    try {
      return await act();
    } catch (error) {
      this.log.topicFailed(operation, error);
      return UNAVAILABLE;
    }
  }
}
