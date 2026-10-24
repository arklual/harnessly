// The field's keys (as in Codex): Enter sends (into the queue while the agent works), Shift+Enter is a new line,
// Ctrl/Cmd+Enter sends right now (into the agent's turn while it works). On a touch keyboard Enter is a new line and
// the send button sends. An IME composition owns its Enter. A person who turned «Enter sends» off (Settings) has Enter as
// a new line everywhere; Ctrl/Cmd+Enter is what sends.

export const KEY_ACTION = { send: 'send', sendNow: 'send-now', newline: 'newline' } as const;
export type TKeyAction = (typeof KEY_ACTION)[keyof typeof KEY_ACTION];

interface IKeyLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
}

/** What a key press in the field means; null: let the field have it. */
export const keyAction = (event: IKeyLike, touch: boolean, enterSends = true): TKeyAction | null => {
  if (event.key !== 'Enter' || event.isComposing || event.altKey) return null;
  if (event.ctrlKey || event.metaKey) return KEY_ACTION.sendNow;
  if (event.shiftKey || touch || !enterSends) return KEY_ACTION.newline;
  return KEY_ACTION.send;
};
