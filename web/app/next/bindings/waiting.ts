// How many background agents the finished answer waits for: the subagents still running while the chat has no live turn
// of its own to show (the agent is done talking, or its turn is over and it only waits for them to report).
import type { ConvId } from '@/next/protocol/v2';
import { useBackground } from '@/next/stores/conversation';
import { useConversation } from '@/next/stores/conversations';

export const useWaitingAgents = (conv: ConvId): number => {
  const tasks = useBackground(conv);
  const state = useConversation(conv)?.state.k;
  if (state !== 'working' && state !== 'ready' && state !== 'idle') return 0;
  return tasks.filter((x) => x.kind === 'subagent' && x.status === 'running').length;
};
