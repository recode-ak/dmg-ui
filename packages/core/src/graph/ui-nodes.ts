import { toJsonSchema } from 'dmg-core';
import type { GraphNodeInput } from 'dmg-core/graph';
import { ExitAddress } from '../address/exit-address';
import type { UiIds } from '../address/ui-ids';
import type { DeclaredNote } from '../manifest/declared-note';
import type {
  AnyNotificationDef,
  RecipientsSpec,
} from '../manifest/notification-def.types';
import type { PlugAction } from '../manifest/plug-action';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { ScreenAction } from '../manifest/screen-action';
import type { AnyScreenDef, RepeatSpec } from '../manifest/screen-def.types';
import type { ScreenExit } from '../manifest/screen-exit';
import type { ScreenLocal } from '../manifest/screen-local';
import type { AnySocketDef } from '../manifest/socket-def.types';
import type { AnyStoryDef, OutcomeSpec } from '../manifest/story-def.types';
import { StoryTree } from '../manifest/story-tree';
import type { AnyUiAppDef } from '../manifest/ui-app-def.types';
import type { AnyUiModuleDef } from '../manifest/ui-module-def.types';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import { UI_NODE_KINDS } from './ui-kinds';
import type {
  UiActionProps,
  UiAppProps,
  UiExitProps,
  UiLocalProps,
  UiModuleProps,
  UiNoteProps,
  UiNotificationActionProps,
  UiNotificationProps,
  UiOutcomeAfterProps,
  UiPlugProps,
  UiRecipientsProps,
  UiScreenProps,
  UiSetProps,
  UiSocketProps,
  UiStoryProps,
  UiVariantProps,
} from './ui-props.types';
import { UiSections } from './ui-sections';
import { UiStoryEntries } from './ui-story-entries';

/**
 * Узлы графа по Def набора UI и приложений UI. `id` — только через `UiIds`;
 * порядок ключей `props` фиксирован, ключ без значения не пишется.
 */
export class UiNodes {
  private readonly sections: UiSections;
  private readonly entries: UiStoryEntries;

  constructor(
    private readonly set: AnyUiSetDef,
    private readonly apps: readonly AnyUiAppDef[],
    private readonly ids: UiIds,
  ) {
    this.sections = UiSections.ofSet(set, ids);
    this.entries = new UiStoryEntries(set, apps, ids);
  }

  list(): GraphNodeInput[] {
    const nodes: GraphNodeInput[] = [this.setNode()];
    for (const module of this.set.modules) {
      nodes.push(this.moduleNode(module));
      for (const screen of module.screens) {
        nodes.push(this.screenNode(screen), ...this.actionNodes(screen));
      }
      for (const story of module.stories) nodes.push(this.storyNode(story));
      for (const notification of module.notifications ?? []) {
        nodes.push(
          this.notificationNode(notification),
          ...this.notificationActionNodes(notification),
        );
      }
      for (const socket of module.sockets) nodes.push(this.socketNode(socket));
      for (const plug of module.plugs) {
        nodes.push(this.plugNode(plug), ...this.variantNodes(plug));
      }
    }
    for (const app of this.apps) nodes.push(this.appNode(app));
    return nodes;
  }

  private setNode(): GraphNodeInput {
    const props: UiSetProps = { app: this.set.app.name };
    return {
      kind: UI_NODE_KINDS.set,
      id: this.ids.set(),
      label: this.set.label,
      description: this.set.description,
      visible: this.set.visible,
      props,
    };
  }

  private moduleNode(module: AnyUiModuleDef): GraphNodeInput {
    const id = this.ids.module(module);
    const props: UiModuleProps = {
      section: this.sections.section(id),
      ...(module.suppliedBy === undefined
        ? {}
        : { suppliedBy: module.suppliedBy }),
    };
    return {
      kind: UI_NODE_KINDS.module,
      id,
      label: module.label,
      description: module.description,
      visible: module.visible,
      props,
    };
  }

  private storyNode(story: AnyStoryDef): GraphNodeInput {
    const props: UiStoryProps = {
      ...(story.hint === undefined ? {} : { hint: story.hint }),
      callers: story.callers,
      goal: story.goal,
      start: this.ids.target(story.start),
      outcomes: Object.entries(story.outcomes).map(([name, outcome]) => ({
        name,
        label: outcome.label,
        description: outcome.description,
        exits: outcome.exits.map((exit) => ({
          screen: this.ids.target(exit.screen),
          exit: exit.name,
        })),
        after: this.afterOf(outcome),
      })),
      startsFrom: this.entries.of(story),
      ...(story.access === undefined
        ? {}
        : { access: story.access.normalize() }),
    };
    return {
      kind: UI_NODE_KINDS.story,
      id: this.ids.story(story),
      label: story.label,
      description: story.description,
      visible: story.visible,
      props,
    };
  }

  private screenNode(screen: AnyScreenDef): GraphNodeInput {
    const props: UiScreenProps = {
      ...(screen.hint === undefined ? {} : { hint: screen.hint }),
      params: toJsonSchema(screen.params),
      ...(screen.state === undefined
        ? {}
        : { state: toJsonSchema(screen.state) }),
      data: toJsonSchema(screen.data),
      ...(screen.primary === undefined ? {} : { primary: screen.primary }),
      ...(screen.talk === undefined ? {} : { talk: screen.talk }),
      locals: Object.values<ScreenLocal>(screen.locals).map((local) =>
        UiNodes.localProps(local),
      ),
      exits: Object.values<ScreenExit>(screen.exits).map((exit) =>
        UiNodes.exitProps(exit),
      ),
      ...UiNodes.notesOf(screen.notes),
      examples: Object.keys(screen.examples),
      ...(screen.refreshNever === undefined
        ? {}
        : { refreshNever: screen.refreshNever }),
    };
    return {
      kind: UI_NODE_KINDS.screen,
      id: this.ids.screen(screen),
      label: screen.label,
      description: screen.description,
      visible: screen.visible,
      props,
    };
  }

  /** Свои действия экрана (`def.actions`); варианты вкладов — узлы под вкладом. */
  private actionNodes(screen: AnyScreenDef): GraphNodeInput[] {
    return Object.values<ScreenAction>(screen.actions).map((action) => ({
      kind: UI_NODE_KINDS.action,
      id: this.ids.action(screen, action.name),
      label: action.label,
      description: action.description,
      visible: action.visible,
      props: UiNodes.actionProps(action),
    }));
  }

  /** Место: договор; без `take` ключа нет. */
  private socketNode(socket: AnySocketDef): GraphNodeInput {
    const { given, take, texts, variants } = socket.normalize();
    const props: UiSocketProps = {
      given,
      ...(take === undefined ? {} : { take }),
      texts,
      variants,
    };
    return {
      kind: UI_NODE_KINDS.socket,
      id: this.ids.socket(socket),
      label: socket.label,
      description: socket.description,
      visible: socket.visible,
      props,
    };
  }

  /** Вклад: свойства — из его нормализованной формы (`PlugDef.normalize`). */
  private plugNode(plug: AnyPlugDef): GraphNodeInput {
    const { label, description, visible, key, texts, data, examples } =
      plug.normalize();
    const props: UiPlugProps = {
      key,
      texts,
      data,
      examples,
      ...(plug.refreshNever === undefined
        ? {}
        : { refreshNever: plug.refreshNever }),
    };
    return {
      kind: UI_NODE_KINDS.plug,
      id: this.ids.plug(plug),
      label,
      description,
      visible,
      props,
    };
  }

  /**
   * Варианты вклада — узлы `variant` под вкладом: действие варианта живёт в
   * наборе (`UiSetDef.actionsOf`), а не в Def экрана места, и на каждом
   * экране места оно одно. Свойства — из нормализованной формы варианта
   * (`PlugAction.normalize`); UC — ребро `invokes`, коды перехватов — рёбра
   * `catches`, заметки к ним — в свойствах.
   */
  private variantNodes(plug: AnyPlugDef): GraphNodeInput[] {
    return Object.values<PlugAction>(plug.variants).map((action) => {
      const form = action.normalize();
      const { hint, input, confirm, link, kind, effect, done, catches } = form;
      const props: UiVariantProps = {
        ...(hint === undefined ? {} : { hint }),
        ...(input === undefined ? {} : { input }),
        ...UiNodes.confirmProps(confirm),
        ...(link === undefined ? {} : { link }),
        kind,
        effect,
        ...(done === undefined ? {} : { done }),
        ...(catches === undefined ? {} : { catches }),
        ...UiNodes.repeatProps(form.repeat),
      };
      return {
        kind: UI_NODE_KINDS.variant,
        id: this.ids.variant(plug, form.variant),
        label: form.label,
        description: form.description,
        visible: form.visible,
        props,
      };
    });
  }

  private notificationNode(notification: AnyNotificationDef): GraphNodeInput {
    // Свои подписи ссылок — `id` экрана → подпись; без своих ключа нет. Экран
    // вне набора — `id` конца-сироты, как у ребра `links` (его называет UI-22).
    const own = notification
      .labelledLinks()
      .map(({ screen, label }) => [this.ids.target(screen), label] as const);
    const props: UiNotificationProps = {
      recipients: UiNodes.recipientsOf(notification.recipients),
      ...(notification.audience === undefined
        ? {}
        : { audience: [...notification.audience] }),
      data: toJsonSchema(notification.data),
      examples: Object.keys(notification.examples),
      ...(own.length === 0 ? {} : { linkLabels: Object.fromEntries(own) }),
      ...UiNodes.notesOf(notification.notes),
    };
    return {
      kind: UI_NODE_KINDS.notification,
      id: this.ids.notification(notification),
      label: notification.label,
      description: notification.description,
      visible: notification.visible,
      props,
    };
  }

  /**
   * Действия уведомления (D-UI-147): видимость — как у уведомления, своей у
   * действия нет; свойства — по виду: у ссылки только путь (D-UI-168).
   */
  private notificationActionNodes(
    notification: AnyNotificationDef,
  ): GraphNodeInput[] {
    return Object.values(notification.actions).map((action) => {
      const props: UiNotificationActionProps =
        'link' in action
          ? { link: action.link }
          : {
              input: action.input,
              reply: action.reply,
              ...UiNodes.repeatProps(action.repeat),
            };
      return {
        kind: UI_NODE_KINDS.notificationAction,
        id: this.ids.notificationAction(notification, action.name),
        label: action.label,
        description: action.description,
        visible: notification.visible,
        props,
      };
    });
  }

  private appNode(app: AnyUiAppDef): GraphNodeInput {
    const props: UiAppProps = {
      set: this.ids.set(),
      channel: app.channel,
      roots: StoryTree.of(app)
        .roots()
        .map((branch) => branch.id),
      entries: Object.entries(app.entries).map(([name, entry]) => ({
        name,
        label: entry.label,
        description: entry.description,
        screen: this.ids.target(entry.address.screen),
        params: entry.address.params,
        ...(entry.text === undefined ? {} : { text: entry.text }),
      })),
    };
    return {
      kind: UI_NODE_KINDS.app,
      id: this.ids.app(app),
      label: app.label,
      description: app.description,
      visible: app.visible,
      props,
    };
  }

  /**
   * Цель исхода: адрес — `id` экрана (вне набора — внешний конец) и
   * параметры; адрес по данным выхода — `id` экрана и пути параметров.
   */
  private afterOf(outcome: OutcomeSpec): UiOutcomeAfterProps {
    const after = outcome.after ?? 'back';
    if (after === 'back' || after === 'home') return after;
    const screen = this.ids.target(after.screen);
    return after instanceof ExitAddress
      ? { screen, from: after.from }
      : { screen, params: after.params };
  }

  /** Свойства действия: ключ только у заданного поля. */
  private static actionProps(action: ScreenAction): UiActionProps {
    return {
      ...(action.hint === undefined ? {} : { hint: action.hint }),
      ...(action.input === undefined
        ? {}
        : { input: toJsonSchema(action.input) }),
      ...UiNodes.confirmProps(action.confirm),
      ...(action.row === undefined ? {} : { row: action.row }),
      ...(action.link === undefined ? {} : { link: action.link }),
      ...(action.back === undefined ? {} : { back: action.back }),
      ...UiNodes.repeatProps(action.repeat),
    };
  }

  /** `repeat` скалярами; без объявления ключей нет. */
  private static repeatProps(repeat: RepeatSpec | undefined): {
    readonly repeat?: true;
    readonly repeatNote?: string;
  } {
    if (repeat === undefined) return {};
    return repeat === true
      ? { repeat }
      : { repeat: true, repeatNote: repeat.note };
  }

  /** Подтверждение скалярами: подпись и описание; без подтверждения ключей нет. */
  private static confirmProps(
    confirm:
      | { readonly label: string; readonly description: string }
      | undefined,
  ): { readonly confirm?: string; readonly confirmDescription?: string } {
    return confirm === undefined
      ? {}
      : { confirm: confirm.label, confirmDescription: confirm.description };
  }

  private static localProps(local: ScreenLocal): UiLocalProps {
    return {
      name: local.name,
      label: local.label,
      description: local.description,
      ...(local.hint === undefined ? {} : { hint: local.hint }),
      ...(local.input === undefined
        ? {}
        : { input: toJsonSchema(local.input) }),
    };
  }

  /** Заметки экрана или уведомления в `props`; без заметок ключа нет (D-UI-175). */
  private static notesOf(group: Readonly<Record<string, DeclaredNote>>): {
    readonly notes?: readonly UiNoteProps[];
  } {
    const notes = Object.values(group);
    if (notes.length === 0) return {};
    return {
      notes: notes.map((note) => ({
        name: note.name,
        label: note.label,
        description: note.description,
        ...(note.data === undefined ? {} : { data: toJsonSchema(note.data) }),
      })),
    };
  }

  private static exitProps(exit: ScreenExit): UiExitProps {
    return {
      name: exit.name,
      label: exit.label,
      ...(exit.description === undefined
        ? {}
        : { description: exit.description }),
      ...(exit.data === undefined ? {} : { data: toJsonSchema(exit.data) }),
    };
  }

  /** UC получателей уходит в ребро `recipients`, в свойствах — вход и поля. */
  private static recipientsOf(recipients: RecipientsSpec): UiRecipientsProps {
    switch (recipients.from) {
      case 'payload':
        return recipients;
      case 'query':
        return {
          from: 'query',
          input: recipients.input,
          fields: recipients.fields,
        };
      case 'place':
        return {
          from: 'place',
          input: recipients.input,
          place: recipients.place,
        };
      default:
        return UiNodes.unknownRecipients(recipients);
    }
  }

  /** Вид получателей, которого общий слой не знает (ERR-06). */
  private static unknownRecipients(recipients: never): never {
    throw new Error(
      `UiNodes: неизвестный вид получателей ${String((recipients as { from?: unknown }).from)}`,
    );
  }
}
