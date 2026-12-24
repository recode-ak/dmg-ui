import type { GraphApp } from 'dmg-core/graph';
import {
  AgentExampleAppDef,
  AgentExampleGraph,
} from 'dmg-core/testing/example-agent';
import { ChatGraphProvider } from 'dmg-ui/chat-ui';
import { MemoryMessenger } from 'dmg-ui/chat-ui/testing';
import { UiGraphProvider } from 'dmg-ui/graph';
import { ExampleAgentUiSetDef } from '../../platform/ui/example-agent-ui.set';
import { EXAMPLE_CHANNELS } from '../example-arch.const';
import { ExampleAgentUiAppDef } from './example-agent.ui-app';

/**
 * Вход графа примера с агентом: поставщики учебного приложения с агентом,
 * `dmg-ui` и общей части мессенджеров; у каждого входа — точка входа (CH-02).
 * @see ./example-agent.arch.test.ts
 */
export const ExampleAgentGraph: GraphApp = {
  def: AgentExampleAppDef,
  providers: [
    ...(AgentExampleGraph.providers ?? []),
    new UiGraphProvider({
      set: ExampleAgentUiSetDef,
      apps: [ExampleAgentUiAppDef],
      channels: EXAMPLE_CHANNELS,
    }),
    new ChatGraphProvider({
      apps: [
        {
          app: ExampleAgentUiAppDef,
          capabilities: MemoryMessenger.editing().capabilities,
          entryPoints: [
            { entry: 'start', via: 'message', key: 'start' },
            { entry: 'assigned', via: 'message', key: 'assigned' },
            { entry: 'menu', via: 'message', key: 'menu' },
            { entry: 'agent', via: 'message', key: 'agent' },
          ],
        },
      ],
    }),
  ],
};

export default ExampleAgentGraph;
