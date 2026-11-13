// A chat remembers its full screen (stores/chat-screen.ts): a screen opened from a chat is kept as that chat's; the chat
// itself, opened again, puts the screen back — unless the person has just come from that screen to the chat, which is
// leaving it.
import { useEffect, useRef } from 'react';
import { forgetScreen, keepScreen, keptScreen, screenOf } from '@/next/stores/chat-screen';
import { goTo, ROUTE, type TRoute } from '@/next/routes/routes';

export const useChatScreen = (route: TRoute) => {
  const from = useRef<TRoute | null>(null);
  useEffect(() => {
    const was = from.current;
    from.current = route;
    const screen = screenOf(route);
    if (screen) {
      keepScreen(screen.conv, screen.path);
      return;
    }
    if (route.kind !== ROUTE.chat) return;
    const left = was !== null && screenOf(was)?.conv === route.id;
    if (left) {
      forgetScreen(route.id);
      return;
    }
    const kept = keptScreen(route.id);
    if (kept) goTo(kept, { replace: true });
  }, [route]);
};
