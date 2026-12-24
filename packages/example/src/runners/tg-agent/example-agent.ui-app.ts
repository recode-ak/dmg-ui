import { UiAppDef } from 'dmg-ui';
import {
  ExampleAgentUi,
  ExampleAgentUiSetDef,
} from '../../platform/ui/example-agent-ui.set';
import { ExampleDialogUiAppDef } from '../dialog/example-dialog.ui-app';

/**
 * Учебное приложение в диалоге с агентом: всё, что у `ExampleDialogUiAppDef`,
 * плюс сторис разговора и вход `agent`.
 */
export const ExampleAgentUiAppDef = UiAppDef.define({
  name: 'exampleAgent',
  label: 'Учебное приложение с агентом в диалоге',
  description: 'Приложение UI учебного примера, где можно спросить агента.',
  set: ExampleAgentUiSetDef,
  channel: ExampleDialogUiAppDef.channel,
  stories: [...ExampleDialogUiAppDef.stories, ExampleAgentUi.story],
  notifications: ExampleDialogUiAppDef.notifications,
  entries: { ...ExampleDialogUiAppDef.entries, agent: ExampleAgentUi.entry },
});
