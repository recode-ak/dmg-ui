import { type DomainError, err, ok, type Result } from 'dmg-core';
import { GetAnswerUcDef } from 'dmg-core/agent';
import {
  type ActionSteps,
  Availability,
  type AvailabilityContext,
  type AvailabilityFns,
  type DataOf,
  type LoadContext,
  ScreenCode,
} from 'dmg-ui';
import { type AgentScreenDef, type AgentUi, placeAction } from './agent-ui';

type Screen = AgentScreenDef;

type Params = LoadContext<Screen>['params'];

/** Исход без ответа; предел месяца и перерыв без срока — неудача. */
const outcomeData = (
  outcome: NonNullable<Params['outcome']>,
  { until, again }: Params,
): DataOf<Screen> => {
  if (outcome !== 'monthLimit' && outcome !== 'paused') {
    return { say: outcome };
  }
  if (until === undefined) return { say: 'failed' };
  if (outcome === 'monthLimit') return { say: outcome, until };
  return { say: outcome, until, ...(again === undefined ? {} : { again }) };
};

/** Код экрана разговора: что показать решают параметры и последний ответ. */
export class AgentScreenCode extends ScreenCode<Screen> {
  override readonly actions: Partial<ActionSteps<Screen>>;
  override readonly availability: Partial<AvailabilityFns<Screen>>;

  constructor(ui: AgentUi) {
    super();
    const screen = ui.screen;
    const places = Object.entries(ui.places).map(([key, place]) => [
      placeAction(key),
      { done: () => place.address() },
    ]);
    this.availability = Object.fromEntries(
      Object.keys(ui.places).map((key) => [
        placeAction(key),
        ({ data }: AvailabilityContext<Screen>) =>
          data.say === 'answer' && data.answer.place === key
            ? Availability.yes()
            : Availability.hidden(),
      ]),
    );
    this.actions = {
      ...Object.fromEntries(places),
      ask: {
        command: ({ input, params }) => ({
          text: input.text,
          fresh: params.fresh === true,
        }),
        done: (_, output) =>
          output.outcome === 'answered'
            ? screen.at({})
            : screen.at({ ...output }),
        caught: ({ params }) =>
          screen.at({
            outcome: 'changed',
            ...(params.fresh === true ? { fresh: true } : {}),
          }),
      },
      finish: {
        command: () => ({}),
        done: () => screen.exits.finished.with(),
      },
    };
  }

  /** Ответ читается и при `fresh`: отказ прав виден до вопроса. */
  override async load({
    params,
    read,
  }: LoadContext<Screen>): Promise<Result<DataOf<Screen>, DomainError>> {
    const reply = await read(GetAnswerUcDef, {});
    if (!reply.ok) return err(reply.error);
    const { outcome, fresh } = params;
    if (outcome !== undefined) return ok(outcomeData(outcome, params));
    const { answer } = reply.value;
    if (fresh === true || answer === undefined) {
      return ok({ say: 'invitation' });
    }
    return ok({ say: 'answer', answer });
  }
}
