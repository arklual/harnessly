// The voice mode in an agent's chat (HRN-1466): what the person asks for out loud goes to the chat's agent as a message,
// and when the agent's turn is over its answer goes back to the voice, which tells it in a sentence or two.
import { useEffect, useRef, useState } from 'react';
import { ItemsBuilder } from '@/next/bindings/feed-items';
import { sendMessage } from '@/next/commands';
import { chatLines } from '@/next/features/app-views/host-handlers';
import { VOICE_MODE } from '@/next/features/voice-live/api';
import type { IDockExtra } from '@/next/bindings/chat-dock';
import VoiceLive, { type IVoiceLiveControls } from '@/next/features/voice-live/voice-live';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { useAgentState } from '@/next/stores/chat-state';

const RESULT_MAX = 1500;

/** The agent's answer as something to say: no code, no markup, not too long. */
export const spokenResult = (md: string): string => {
  const plain = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>*\-\s]+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > RESULT_MAX ? `${plain.slice(0, RESULT_MAX)}…` : plain;
};

interface IVoiceLiveAgentProps {
  machine: MachineId;
  conv: ConvId;
  /** The host's additions (a design's picked blocks and open page): a spoken task carries them as a typed one does. */
  extra?: IDockExtra | null;
}

const VoiceLiveAgent = ({ machine, conv, extra = null }: IVoiceLiveAgentProps) => {
  const agent = useAgentState(conv);
  const working = agent?.k === 'working';
  const [tasks, setTasks] = useState<readonly string[]>([]);
  const controls = useRef<IVoiceLiveControls | null>(null);
  const started = useRef(false);

  // A task is over when the agent has worked since it was sent and stopped.
  useEffect(() => {
    if (tasks.length === 0) return;
    if (working) {
      started.current = true;
      return;
    }
    if (!started.current) return;
    started.current = false;
    const last = chatLines(new ItemsBuilder(conv, machine).snapshot(), 1)[0];
    const text = last?.role === 'assistant' ? spokenResult(last.text) : '';
    const task = tasks[tasks.length - 1];
    setTasks([]);
    void controls.current?.say(text || 'The agent finished without an answer.', task);
  }, [working, tasks, conv, machine]);

  return (
    <VoiceLive
      machine={machine}
      mode={VOICE_MODE.agent}
      context={() => extra?.voiceContext ?? ''}
      working={tasks.length > 0}
      controlsRef={controls}
      onTask={(task) => {
        if (!task.text.trim()) return;
        setTasks((was) => [...was, task.id]);
        const text = extra ? extra.wrap(task.text) : task.text;
        sendMessage(machine, { conversationId: conv, text, attachments: [], mode: 'queue' });
        extra?.onSent();
      }}
      onEnd={() => {
        setTasks([]);
        started.current = false;
      }}
    />
  );
};

export default VoiceLiveAgent;
