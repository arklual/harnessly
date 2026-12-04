// The model picker gallery: showcases the main screen, grouped Provider Accounts screen, and inline "New chat"
// cross-provider handoff pane (with Summary / Full context / Link only).
import '@/next/styles/tokens.css';
import '@/next/styles/base.css';
import '@/next/styles/shell.css';
import '@/next/styles/ui.css';
import '@/next/styles/icons.css';
import '@/next/styles/chat.css';
import '@/next/styles/composer.css';
import { useEffect, useRef, useState } from 'react';
import { PortalContext } from '@/next/ui/portal';
import ModelPicker, {
  type IPickerAccounts,
  type IProviderAccount,
} from '@/next/features/composer/model-picker';
import { type IModelChoice, type IPickerAgent } from '@/next/features/composer/agents';
import type { LimitsView } from '@/next/features/limits/model';
import type { AgentModel, Effort } from '@/next/protocol/v2';

const levels: Effort[] = ['low', 'medium', 'high', 'max'];
const model = (id: string, label: string, hint = '', fast = false): AgentModel => ({
  id,
  label,
  hint,
  efforts: levels,
  defaultEffort: 'medium',
  fast,
});

const agents: IPickerAgent[] = [
  {
    provider: 'claude',
    name: 'Claude Code',
    short: 'Claude',
    models: [
      model('opus', 'Opus 5.5', '', true),
      model('sonnet', 'Sonnet 5.5', '', true),
      model('haiku', 'Haiku 4.5'),
    ],
    canSwitch: true,
    available: true,
    status: 'ready',
  },
  {
    provider: 'codex',
    name: 'OpenAI Codex',
    short: 'Codex',
    models: [model('gpt-6.2', 'GPT-6.2-Sol', '', true), model('gpt-6.2-astra', 'GPT-6.2-Astra')],
    canSwitch: true,
    available: true,
    status: 'ready',
  },
  {
    provider: 'claude',
    profile: 'kimi',
    vendor: 'kimi',
    name: 'Kimi Code',
    short: 'Kimi Code',
    models: [model('k31', 'K3.1 Pro'), model('k3', 'K3'), model('k27', 'K2.7 Code')],
    canSwitch: true,
    available: true,
    status: 'ready',
  },
];

const future = Math.floor(Date.now() / 1000) + 7200;
const mockAccounts: IProviderAccount[] = [
  {
    id: 'm1:personal',
    provider: 'claude',
    machineId: 'm1',
    machineName: 'dev-box-1',
    online: true,
    name: 'Личный',
    plan: 'Max',
    leftPct: 16,
    resetsAt: future,
    windows: [
      { kind: 'five_hour', usedPct: 32, resetsAt: future },
      { kind: 'seven_day', usedPct: 84, resetsAt: future + 86400 * 3 },
    ],
  },
  {
    id: 'm1:team',
    provider: 'claude',
    machineId: 'm1',
    machineName: 'dev-box-1',
    online: true,
    name: 'Командный',
    plan: 'Team',
    leftPct: 59,
    resetsAt: future + 86400 * 2,
    windows: [
      { kind: 'five_hour', usedPct: 12, resetsAt: future },
      { kind: 'seven_day', usedPct: 41, resetsAt: future + 86400 * 2 },
    ],
  },
  {
    id: 'm2:work',
    provider: 'claude',
    machineId: 'm2',
    machineName: 'dev-box-2',
    online: true,
    name: 'Рабочий',
    plan: 'Max 20x',
    leftPct: 88,
    resetsAt: future + 86400 * 4,
    windows: [
      { kind: 'five_hour', usedPct: 5, resetsAt: future },
      { kind: 'seven_day', usedPct: 12, resetsAt: future + 86400 * 4 },
    ],
  },
];

const mockLimits: LimitsView = {
  state: 'ready',
  provider: 'claude',
  limits: {
    plan: 'max',
    fiveHour: { usedPct: 32, resetsAt: future, forecast: null },
    sevenDay: { usedPct: 84, resetsAt: future + 86400 * 3, forecast: null },
    month: null,
    balance: null,
    estimate: false,
    unofficial: false,
    updatedAt: null,
    error: null,
    rejected: false,
  },
  spend: null,
};

const Gallery = () => {
  const [value, setValue] = useState<IModelChoice>({
    provider: 'claude',
    model: 'opus',
    effort: 'medium',
    ultracode: false,
    fast: false,
    permission: 'bypass',
  });
  const [acctId, setAcctId] = useState<string>('m1:personal');
  const [lastHandoff, setLastHandoff] = useState<string>('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = 'dark';
    document.body.style.background = 'var(--hx-bg-app)';
  }, []);

  const activeAccount =
    acctId === 'auto'
      ? mockAccounts.reduce((best, a) => ((a.leftPct ?? 0) > (best.leftPct ?? 0) ? a : best), mockAccounts[0])
      : (mockAccounts.find((a) => a.id === acctId) ?? mockAccounts[0]);

  const accounts: IPickerAccounts = {
    list: mockAccounts,
    selectedId: acctId,
    active: activeAccount,
    isAuto: acctId === 'auto',
    onPick: setAcctId,
    labelByKey: {
      claude: acctId === 'auto' ? 'auto' : activeAccount.name,
    },
  };

  return (
    <PortalContext.Provider value={rootRef}>
      <div ref={rootRef} className="hx-root" style={{ position: 'absolute', inset: 0 }}>
        <div
          style={{
            position: 'absolute',
            inset: '60px 0 0',
            overflow: 'hidden',
            display: 'grid',
            alignContent: 'end',
            paddingBottom: 60,
            justifyItems: 'center',
          }}
        >
          <div style={{ width: 520, padding: 20, borderRadius: 24, border: '1px solid var(--hx-border)' }}>
            <div style={{ height: 32, color: 'var(--hx-fg-3)' }}>{lastHandoff || 'Опишите задачу…'}</div>
            <ModelPicker
              value={value}
              agents={[agents[0]]}
              locked
              onChange={(next) => setValue(next)}
              offersUltracode
              ultracodeAsked={null}
              limits={mockLimits}
              accounts={accounts}
              handoff={{
                agents: agents.slice(1),
                onPick: (target, m) => setLastHandoff(`Legacy handoff -> ${target.short} ${m.label}`),
                onQuickHandoff: async (target, m, mode) => {
                  setLastHandoff(`New chat -> ${target.short} ${m.label} (${mode})`);
                },
              }}
            />
          </div>
        </div>
      </div>
    </PortalContext.Provider>
  );
};

export default Gallery;
