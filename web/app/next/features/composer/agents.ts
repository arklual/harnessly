// What each agent can be asked to run, as the machine reports it (machine.agents[].models): the picker over the field
// shows these models and, per model, the depths of thinking it takes. A model's id is what the CLI takes in --model.
import {
  PROVIDERS,
  type AgentInstallStatus,
  type AgentModel,
  type Effort,
  type MachineAgent,
  type Provider,
} from '@/next/protocol/v2';
import { t } from '@/next/i18n';

export interface IPickerAgent {
  provider: Provider;
  name: string;
  short: string;
  models: readonly AgentModel[];
  /** A running chat of this agent takes a new model. */
  canSwitch: boolean;
  /** Ready to run with known models; else its segment says why (not installed, not signed in). */
  available: boolean;
  status: AgentInstallStatus;
}

export interface IModelChoice {
  provider: Provider;
  model: string | null;
  /** Null: the model's own default depth, or one the agent has not said. */
  effort: Effort | null;
}

export const effortLabel = (effort: Effort): string => t(`next.picker.effort.${effort}`);
export const effortHint = (effort: Effort): string => t(`next.picker.effortHint.${effort}`);

const NAMES: Record<Provider, { name: string; short: string }> = {
  claude: { name: 'Claude Code', short: 'Claude' },
  codex: { name: 'Codex', short: 'Codex' },
};

const pickerAgent = (agent: MachineAgent): IPickerAgent => ({
  provider: agent.provider,
  ...NAMES[agent.provider],
  models: agent.models,
  canSwitch: agent.canSwitchModel,
  available: agent.status === 'ready' && agent.models.length > 0,
  status: agent.status,
});

/** Every agent the machine reports, in the protocol's order: the picker's segments; one not ready says why. */
export const pickerAgents = (agents: readonly MachineAgent[]): IPickerAgent[] =>
  PROVIDERS.flatMap((provider) => agents.filter((a) => a.provider === provider)).map(pickerAgent);

/** Why an agent cannot start a chat, in its segment. */
export const unavailableNote = (agent: IPickerAgent): string =>
  t(agent.status === 'login-required' ? 'next.picker.loginRequired' : 'next.picker.notInstalled', {
    agent: agent.name,
  });

/** One agent of the machine, for a chat that already runs it; null when the machine does not report it. */
export const pickerAgentOf = (agents: readonly MachineAgent[], provider: Provider): IPickerAgent | null => {
  const agent = agents.find((a) => a.provider === provider);
  return agent ? pickerAgent(agent) : null;
};

export const modelOf = (agent: IPickerAgent, model: string | null): AgentModel | null =>
  agent.models.find((m) => m.id === model) ?? null;

/** The model as the pill names it: its label, or the id the agent reported when the machine does not list it. */
export const modelName = (agent: IPickerAgent, model: string | null): string =>
  modelOf(agent, model)?.label ?? model ?? agent.name;

/** The depth the chat runs at: the asked one, or the model's default. */
export const effectiveEffort = (model: AgentModel | null, effort: Effort | null): Effort | null =>
  effort ?? model?.defaultEffort ?? null;

/** A new chat starts on the agent's first model at its default depth. */
export const firstChoice = (agent: IPickerAgent): IModelChoice => ({
  provider: agent.provider,
  model: agent.models[0].id,
  effort: agent.models[0].defaultEffort,
});

/** A model change keeps the depth when the new model takes it, else takes the new model's default. */
export const withModel = (choice: IModelChoice, agent: IPickerAgent, model: AgentModel): IModelChoice => ({
  provider: agent.provider,
  model: model.id,
  effort: choice.effort && model.efforts.includes(choice.effort) ? choice.effort : model.defaultEffort,
});
