// Публичный вход ядра dmg-ui: манифесты UI, адрес, проверка адреса снаружи, логика и исполнитель экрана.

export { Address } from './address/address';
export {
  AddressCodec,
  type AddressJson,
  type AddressRejection,
} from './address/address-codec';
export { ExitAddress, type ExitParamsFrom } from './address/exit-address';
export { ExternalUrl } from './address/external-url';
export { UiIds } from './address/ui-ids';
export type { BoundChoice, FieldBinding } from './form/field-binding.types';
export type { FormReadiness } from './form/form-readiness';
export type {
  FormRoute,
  RoutePosition,
  RouteStep,
  RouteStepState,
} from './form/form-route';
export type { FormSnapshot } from './form/form-snapshot.types';
export { InputForm } from './form/input-form';
export { FORM_TEXTS } from './form/input-form.const';
export type {
  FormBlock,
  FormBlocked,
  FormClearResult,
  FormField,
  FormJson,
  FormJsonSpec,
  FormRebaseSpec,
  FormRejection,
  FormSpec,
  FormSubmission,
  FormValue,
  SummaryRow,
} from './form/input-form.types';
export type {
  ActionFieldEdit,
  ActionFieldsSpec,
  ActionInputOf,
} from './manifest/action-fields.types';
export { AppScreens } from './manifest/app-screens';
export { DataPath } from './manifest/data-path';
export { DefText } from './manifest/def-text';
export { type ExitTarget, ExitTargets } from './manifest/exit-targets';
export {
  type AppHelpCard,
  type HelpCardRule,
  type HelpCardSpec,
  HelpCards,
} from './manifest/help-cards';
export type { NormalizedSchema } from './manifest/normalized.types';
export { NotificationAction } from './manifest/notification-action';
export {
  type AnyNotificationDef,
  type NormalizedNotification,
  type NormalizedNotificationAction,
  type NormalizedRecipients,
  type NotificationActionOf,
  type NotificationActionSpec,
  NotificationDef,
  type NotificationDefActions,
  type NotificationExampleSpec,
  type NotificationLinkSpec,
  type NotificationNotes,
  type NotificationScreenLinkSpec,
  type NotificationSpec,
  type RecipientsSpec,
} from './manifest/notification-def';
export { NotificationLink } from './manifest/notification-link';
export {
  NotificationNote,
  type NotificationNoteValue,
} from './manifest/notification-note';
export { PlugAction } from './manifest/plug-action';
export type { PlugBindings, PlugHost } from './manifest/plug-bindings';
export {
  type AnyPlugDef,
  type GoTargetOf,
  type GoVariantSpec,
  type LinkVariantSpec,
  type NormalizedPlug,
  type NormalizedPlugCatch,
  type NormalizedVariant,
  type PlugCatchSpec,
  PlugDef,
  type PlugExampleSpec,
  type PlugNoteValue,
  type PlugSpec,
  type PlugVariants,
  type PressVariantSpec,
  type VariantKindOf,
  type VariantSpec,
} from './manifest/plug-def';
export {
  PlugShow,
  type PlugShowOf,
  type PlugShowTexts,
  type PlugShowVariant,
} from './manifest/plug-show';
export type {
  PlugTextBranch,
  PlugTextBy,
  PlugTextLine,
  PlugTextTemplate,
  PlugTextWhen,
} from './manifest/plug-text';
export { RefreshOn } from './manifest/refresh-on';
export { ScreenAction } from './manifest/screen-action';
export {
  type ActionSpec,
  type AnyScreenDef,
  type CatchFieldSpec,
  type CatchFormSpec,
  type CatchSpec,
  type DataOf,
  type EmptyParams,
  type ExitSpec,
  type HintText,
  type InputSchema,
  type InputSchemaOf,
  type ItemTexts,
  type LinkOf,
  type LocalSpec,
  type NormalizedAction,
  type NormalizedExit,
  type NormalizedLocal,
  type NormalizedNote,
  type NormalizedRefresh,
  type NormalizedScreen,
  type NoteSpec,
  type ParamsOf,
  type ParamsSchemaOf,
  type RefreshDeclSpec,
  type RefreshSpec,
  type RepeatSpec,
  type RowSpec,
  type ScreenActions,
  ScreenDef,
  type ScreenExampleSpec,
  type ScreenExits,
  type ScreenLocals,
  type ScreenNotes,
  type ScreenSpec,
  type StateOf,
  type StateSchemaOf,
  type StrictSchema,
  type UcOf,
} from './manifest/screen-def';
export { type ExitValue, ScreenExit } from './manifest/screen-exit';
export { ScreenLocal } from './manifest/screen-local';
export { type NoteValue, ScreenNote } from './manifest/screen-note';
export {
  type AnySocketDef,
  type NormalizedSocket,
  type NormalizedSocketAt,
  type NormalizedSocketText,
  type NormalizedSocketVariant,
  type SocketAtSpec,
  SocketDef,
  type SocketSpec,
  type SocketTextSpec,
  type SocketVariantSpec,
  type TakeSchemaOf,
  type VariantKind,
} from './manifest/socket-def';
export {
  type AnyStoryDef,
  type NormalizedAfter,
  type NormalizedOutcome,
  type NormalizedStory,
  type OutcomeAfter,
  type OutcomeSpec,
  StoryDef,
  type StorySpec,
} from './manifest/story-def';
export {
  type OmittedStory,
  type StoryBranch,
  StoryTree,
} from './manifest/story-tree';
export {
  type AnyUiAppDef,
  type EntrySpec,
  type NormalizedEntry,
  type NormalizedUiApp,
  UiAppDef,
  type UiAppSpec,
} from './manifest/ui-app-def';
export {
  type AnyUiModuleDef,
  type NormalizedUiModule,
  UiModuleDef,
  type UiModuleSpec,
} from './manifest/ui-module-def';
export {
  type AnyUiSetDef,
  type NormalizedUiSet,
  UiSetDef,
  type UiSetSpec,
} from './manifest/ui-set-def';
export type { ActRequest, LocalRequest } from './runtime/action-run';
export { AppCodeLoaders } from './runtime/app-code-loaders';
export { CodeLoader, CodeLoaders } from './runtime/code-loaders';
export type { RenderContext, ViewContext } from './runtime/context.types';
export {
  ModuleRegistries,
  type ModuleRegistry,
  type RegistryScope,
} from './runtime/module-registries';
export {
  type NotificationActionResult,
  NotificationActions,
  type NotificationActionsSpec,
  type NotificationPress,
} from './runtime/notification-actions';
export {
  NotificationCode,
  type NotificationDataOf,
  type NotificationDone,
  type NotificationLoadContext,
  type NotificationPayloadOf,
  type NotificationPlaceOf,
} from './runtime/notification-code';
export type { NotificationOutlink } from './runtime/notification-targets.types';
export type {
  ActionOutcome,
  ActionView,
  InstanceJson,
  InstanceView,
  LocalOutcome,
  LocalView,
  Refusal,
  ScreenViewOf,
  UnavailableReason,
  ViewChange,
} from './runtime/outcome.types';
export type {
  PlugWatch,
  RefreshPort,
  RefreshSignal,
  UcCall,
  UcPort,
} from './runtime/ports.types';
export { RefusalText } from './runtime/refusal-text';
export { rowGroups } from './runtime/row-groups';
export type { RowCell, RowGroup } from './runtime/row-groups.types';
export {
  type HelpItem,
  type HelpSheet,
  ScreenHelp,
} from './runtime/screen-help';
export type { ScreenInstance } from './runtime/screen-instance';
export {
  type NotificationPreview,
  type PlugSample,
  ScreenPreview,
  type ScreenPreviewSpec,
} from './runtime/screen-preview';
export {
  type OpenOptions,
  ScreenRuntime,
  type ScreenRuntimeSpec,
} from './runtime/screen-runtime';
export { UiCompleteness } from './runtime/ui-completeness';
export type {
  UiFault,
  UiObserver,
  UiRecord,
} from './runtime/ui-observer.types';
export type { FieldCondition } from './schema/field-condition.types';
export { FieldDate } from './schema/field-date';
export { FieldDescription } from './schema/field-description';
export { FIELD_KINDS } from './schema/field-description.const';
export type {
  FieldExample,
  FieldFormat,
  FieldKind,
  FieldLimits,
  FieldShape,
} from './schema/field-description.types';
export { FieldInput } from './schema/field-input';
export {
  FIELD_LAYOUT_KEY,
  type FieldLayout,
  fieldLayout,
} from './schema/field-layout';
export { FIELD_LONG_KEY, fieldLong } from './schema/field-long';
export { FIELD_MARKED_KEY, fieldMarked } from './schema/field-marked';
export {
  FIELD_SHOW_KEY,
  type FieldShown,
  fieldShow,
} from './schema/field-show';
export {
  FIELD_SKIP_KEY,
  FIELD_SKIP_MAX,
  fieldSkip,
} from './schema/field-skip';
export { FIELD_WHEN_KEY, fieldWhen } from './schema/field-when';
export type { FieldIssue } from './schema/schema-check';
export type { ActionContext, Place } from './screen/action-context.types';
export {
  type ActionField,
  ActionInput,
  type InputRejection,
} from './screen/action-input';
export { Availability, type ViewAvailability } from './screen/availability';
export {
  type GivenOf,
  type PlugAnswer,
  type PlugAvailabilityFns,
  type PlugChoicesFns,
  PlugCode,
  type PlugCommandContext,
  type PlugCommands,
  type PlugDataOf,
  type PlugDefaultsFns,
  type PlugGoContext,
  type PlugGoes,
  type PlugLoadContext,
  type PlugLoaded,
  type PlugNoticeLoadContext,
  type PlugScreenLoadContext,
  type PlugViewContext,
  type TakeOf,
} from './screen/plug-code';
export { PlugRefused } from './screen/plug-refused';
export {
  type ActionEditing,
  type ActionStep,
  type ActionSteps,
  type AfterPlugContext,
  type AvailabilityContext,
  type AvailabilityFn,
  type AvailabilityFns,
  type Choice,
  type FieldChoices,
  type FieldValues,
  type InputOf,
  type LoadContext,
  type LocalFn,
  type LocalFns,
  type PlugsPort,
  type ReadPort,
  type RowChoice,
  ScreenCode,
  type StepContext,
  type UcInputFor,
  type UcOutputFor,
} from './screen/screen-code';
export {
  type ActionName,
  type LocalName,
  ScreenLogic,
} from './screen/screen-logic';
export type {
  NotedTransition,
  Transition,
} from './screen/transition.types';
