// Вход dmg-ui/agent: разговор с агентом `dmg-core/agent` одним объявлением —
// UI-модуль, сторис, вход, код экрана и представление беседы.

export { agentChatViews } from './agent.view';
export { AgentUi, agentCodes } from './agent-ui';
export type {
  AgentPlaceSpec,
  AgentPlacesOf,
  AgentTexts,
  AgentUiSpec,
} from './agent-ui.types';
