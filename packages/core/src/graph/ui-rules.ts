import type { GraphRule } from 'dmg-core/graph';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import { AuxiliaryModuleRule } from './rules/auxiliary-module.rule';
import { BackActionRule } from './rules/back-action.rule';
import { CatchFieldRule } from './rules/catch-field.rule';
import { CatchesOfUcRule } from './rules/catches-of-uc.rule';
import { ConditionOrderRule } from './rules/condition-order.rule';
import { DefTextSlotsRule } from './rules/def-text-slots.rule';
import { EntryTextRule } from './rules/entry-text.rule';
import { EventNodeCommandRule } from './rules/event-node-command.rule';
import { ExamplePayloadRule } from './rules/example-payload.rule';
import { ExamplesBySchemaRule } from './rules/examples-by-schema.rule';
import { ExitAddressRule } from './rules/exit-address.rule';
import { ExitTargetsRule } from './rules/exit-targets.rule';
import { ExitWithoutOutcomeRule } from './rules/exit-without-outcome.rule';
import { FilledTextsRule } from './rules/filled-texts.rule';
import { ForeignTargetRule } from './rules/foreign-target.rule';
import { InvokesOnlyCommandRule } from './rules/invokes-only-command.rule';
import { LinkActionRule } from './rules/link-action.rule';
import { LocalActionNamesRule } from './rules/local-action-names.rule';
import { ModuleScreensRule } from './rules/module-screens.rule';
import { NotificationActionRule } from './rules/notification-action.rule';
import { OrphanReferenceRule } from './rules/orphan-reference.rule';
import { PlaceNotificationRule } from './rules/place-notification.rule';
import { PlugSocketRule } from './rules/plug-socket.rule';
import { PlugTextBranchRule } from './rules/plug-text-branch.rule';
import { PrimaryActionRule } from './rules/primary-action.rule';
import { ReadsOnlyQueryRule } from './rules/reads-only-query.rule';
import { RecipientFieldsRule } from './rules/recipient-fields.rule';
import { RefreshRecordRule } from './rules/refresh-record.rule';
import { RowActionRule } from './rules/row-action.rule';
import { SchemaFieldTextsRule } from './rules/schema-field-texts.rule';
import { ScreenUsesHiddenRule } from './rules/screen-uses-hidden.rule';
import { ScreenWithoutStoryRule } from './rules/screen-without-story.rule';
import { SensitiveExamplesRule } from './rules/sensitive-examples.rule';
import { SocketAtRule } from './rules/socket-at.rule';
import { StoryCallersRule } from './rules/story-callers.rule';
import { StoryFormRule } from './rules/story-form.rule';
import { StoryLeadsRule } from './rules/story-leads.rule';
import { StrictParamsRule } from './rules/strict-params.rule';
import { TalkRule } from './rules/talk.rule';
import { TransitionOutsideAppRule } from './rules/transition-outside-app.rule';
import { TransitionOutsideStoryRule } from './rules/transition-outside-story.rule';
import { UnreachableScreenRule } from './rules/unreachable-screen.rule';
import { UnsupportedFieldKindRule } from './rules/unsupported-field-kind.rule';
import { VariantEffectRule } from './rules/variant-effect.rule';
import { VisibleWithoutScreenRule } from './rules/visible-without-screen.rule';

/** Правила графа ядра UI. */
export class UiRules {
  private constructor(private readonly set: AnyUiSetDef) {}

  /**
   * Правила по порядку ID: UI-01…UI-27, кроме UI-06 — полноту реестров
   * держат их конструкторы (`UiCompleteness`), затем граница модулей
   * UI-35…UI-37, затем форма действия строки UI-38, привязка перехваченной
   * ошибки к полю UI-39, условие поля UI-40, уведомление в место UI-41,
   * форма действия уведомления UI-42, форма действия-ссылки UI-43,
   * подстановки Def-текста UI-44, затем место и вклад: место вклада UI-45,
   * «что будет» варианта UI-46, путь места на экране UI-47, затем действие
   * вместо возврата по пути UI-48, цель исхода по данным выхода UI-49,
   * ветка текста вклада по схеме данных UI-50 (R-63).
   * Набор нужен UI-20, UI-38, UI-43 и UI-47
   * (правила по Def: схемы valibot); `UiIds` здесь не строится и не бросает.
   */
  static of(set: AnyUiSetDef): readonly GraphRule[] {
    return new UiRules(set).list();
  }

  private list(): readonly GraphRule[] {
    return [
      new StoryCallersRule(),
      new ScreenWithoutStoryRule(),
      new TransitionOutsideStoryRule(),
      new ExitWithoutOutcomeRule(),
      new TransitionOutsideAppRule(),
      new UnreachableScreenRule(),
      new ReadsOnlyQueryRule(),
      new InvokesOnlyCommandRule(),
      new EventNodeCommandRule(),
      new VisibleWithoutScreenRule(),
      new ScreenUsesHiddenRule(),
      new FilledTextsRule(),
      new SchemaFieldTextsRule(),
      new CatchesOfUcRule(),
      new PrimaryActionRule(),
      new RefreshRecordRule(),
      new RecipientFieldsRule(),
      new StrictParamsRule(),
      new ExamplesBySchemaRule(this.set),
      new LocalActionNamesRule(),
      new OrphanReferenceRule(),
      new StoryFormRule(),
      new StoryLeadsRule(),
      new ExitTargetsRule(),
      new SensitiveExamplesRule(),
      new UnsupportedFieldKindRule(),
      new ModuleScreensRule(),
      new ForeignTargetRule(),
      new AuxiliaryModuleRule(),
      new RowActionRule(this.set),
      new CatchFieldRule(),
      new ConditionOrderRule(),
      new PlaceNotificationRule(),
      new NotificationActionRule(),
      new LinkActionRule(this.set),
      new DefTextSlotsRule(),
      new PlugSocketRule(),
      new VariantEffectRule(),
      new SocketAtRule(this.set),
      new BackActionRule(),
      new ExitAddressRule(),
      new PlugTextBranchRule(),
      new ExamplePayloadRule(this.set),
      new EntryTextRule(),
      new TalkRule(),
    ];
  }
}
