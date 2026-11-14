// The agent of the Settings window (HRN-1381): the island at the bottom of the screen. What the person writes goes to
// the machine's window agent (POST ui-agent), a quick model with no chat and no terminal: it takes the person where
// they asked at once and answers in a line, or offers a change of a setting that the person confirms right here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { refusalOf, type ISettingChangesHandle } from '@/next/bindings/settings-changes';
import AgentIsland, {
  ISLAND,
  type IIslandAction,
  type IIslandChange,
  type IIslandOption,
  type TIslandPhase,
} from '@/next/features/settings/agent-island';
import { putSetting } from '@/next/features/settings/changes-api';
import {
  askUIAgent,
  routeOfPlace,
  uiPlaces,
  UI_EVENT,
  UI_NO_MODEL,
  type TUIEvent,
} from '@/next/features/settings/ui-agent-api';
import { t } from '@/next/i18n';
import type { MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE, type SettingsSection } from '@/next/routes/routes';

/** How long the card over the field takes to leave (styles/settings.css, .hx-isle__reply[data-state]). */
const CLOSE_MS = 160;

type TConfirm = Extract<TUIEvent, { type: typeof UI_EVENT.confirm }>;

interface IIsle {
  phase: TIslandPhase;
  text: string;
  /** A change the agent offers, waiting for the person's yes. */
  offer: TConfirm | null;
  made: IIslandChange | null;
  /** The way on when the agent could not answer (pick a model). */
  action: IIslandAction | null;
  saving: boolean;
}

const IDLE: IIsle = { phase: ISLAND.idle, text: '', offer: null, made: null, action: null, saving: false };

interface ISettingsAgentProps {
  machine: MachineId;
  /** The section open now: the agent is told where the person is. */
  section: SettingsSection | null;
  /** The sections this window does not show. */
  hidden: readonly SettingsSection[];
  changes: ISettingChangesHandle;
}

const SettingsAgent = ({ machine, section, hidden, changes }: ISettingsAgentProps) => {
  const [isle, setIsle] = useState<IIsle>(IDLE);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asking = useRef<AbortController | null>(null);
  const places = useMemo(() => uiPlaces(hidden), [hidden]);

  useEffect(
    () => () => {
      clearTimeout(closeTimer.current ?? undefined);
      asking.current?.abort();
    },
    [],
  );

  const onEvent = useCallback((event: TUIEvent) => {
    if (event.type === UI_EVENT.go) {
      const route = routeOfPlace(event.place);
      if (route) goTo(route);
      return;
    }
    if (event.type === UI_EVENT.confirm) {
      setIsle((was) => ({ ...was, offer: event }));
      return;
    }
    if (event.type === UI_EVENT.delta) {
      // The words are shown as they come; the card turns into the question when the offer is read through.
      setIsle((was) => ({ ...was, phase: ISLAND.done, text: was.text + event.text }));
      return;
    }
    if (event.type === UI_EVENT.done) {
      setIsle((was) => ({
        ...was,
        phase: was.offer ? ISLAND.ask : ISLAND.done,
        text: event.text || was.text,
      }));
      return;
    }
    const noModel = event.code === UI_NO_MODEL;
    setIsle({
      ...IDLE,
      phase: ISLAND.failed,
      text: event.message || t('next.settings.agentIsle.failed'),
      action: noModel
        ? {
            label: t('next.settings.agentIsle.pickModel'),
            onClick: () => goTo({ kind: ROUTE.settings, section: 'smart' }),
          }
        : null,
    });
  }, []);

  const onSend = useCallback(
    (words: string) => {
      clearTimeout(closeTimer.current ?? undefined);
      setClosing(false);
      asking.current?.abort();
      const ask = new AbortController();
      asking.current = ask;
      setIsle({ ...IDLE, phase: ISLAND.thinking });
      void askUIAgent(
        machine,
        words,
        section ? `settings/${section}` : 'settings',
        places,
        ask.signal,
        onEvent,
      );
    },
    [machine, section, places, onEvent],
  );

  const onDismiss = useCallback(() => {
    asking.current?.abort();
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setIsle(IDLE);
      setClosing(false);
    }, CLOSE_MS);
  }, []);

  const confirm = useCallback(
    async (offer: TConfirm) => {
      setIsle((was) => ({ ...was, saving: true }));
      const res = await putSetting(machine, offer.key, offer.value);
      const refused = refusalOf(res);
      if (refused !== null) {
        setIsle({ ...IDLE, phase: ISLAND.failed, text: refused });
        return;
      }
      changes.refresh();
      setIsle({
        ...IDLE,
        phase: ISLAND.done,
        text: t('next.settings.agentIsle.changed'),
        made: { id: offer.key, title: offer.title, was: offer.was, now: offer.label, busy: false },
      });
    },
    [machine, changes],
  );

  const offer = isle.offer;
  const options: IIslandOption[] =
    isle.phase === ISLAND.ask && offer
      ? [
          {
            label: isle.saving ? t('next.settings.agentIsle.saving') : t('next.settings.agentIsle.confirm'),
            hint: `${offer.title}: ${offer.was} → ${offer.label}`,
            onPick: () => void confirm(offer),
          },
          { label: t('next.settings.agentIsle.decline'), hint: '', onPick: onDismiss },
        ]
      : [];

  // A change made here can be taken back from the island like an agent's, while it is still the setting's newest.
  const made = isle.made;
  const mark = made ? changes.marks[made.id] : undefined;
  const shown: IIslandChange[] = made ? [{ ...made, busy: mark?.busy ?? false, onUndo: mark?.onUndo }] : [];

  const suggestions = useMemo(
    () => [t('next.settings.agentIsle.suggest1'), t('next.settings.agentIsle.suggest2')],
    [],
  );

  return (
    <AgentIsland
      phase={isle.phase}
      text={isle.text}
      changes={shown}
      options={options}
      closing={closing}
      suggestions={suggestions}
      onSend={onSend}
      onDismiss={onDismiss}
      action={isle.action ?? undefined}
    />
  );
};

export default SettingsAgent;
