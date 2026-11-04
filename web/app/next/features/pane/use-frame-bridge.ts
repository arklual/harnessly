// The browser tab's talk with the bridge of its page: whether it can pick, the element picked, the page's own address
// as it moves on, and the offer page's «Открыть» for a redirect to another site. Only messages of the tab's frame from
// the slot's origin count.
import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { readFrameMessage, type IFramePicked } from '@/next/features/pane/frame-bridge';

interface IFrameBridgeArgs {
  frame: RefObject<HTMLIFrameElement | null>;
  /** The slot's origin; null before the slot is open. */
  origin: string | null;
  /** The person pressed «Открыть» on the offer of a redirect to another site. */
  onOpen: (url: string) => void;
}

export const useFrameBridge = ({ frame, origin, onOpen }: IFrameBridgeArgs) => {
  // Null until the page's bridge says hello: a page without one cannot pick.
  const [picking, setPicking] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<IFramePicked | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const opened = useEffectEvent((url: string) => onOpen(url));

  useEffect(() => {
    if (origin === null) return;
    const onMessage = (event: MessageEvent) => {
      const known = frame.current?.contentWindow ?? null;
      if (known === null || event.source !== known || event.origin !== origin) return;
      const message = readFrameMessage(event.data);
      if (!message) return;
      if (message.k === 'hello') {
        setPicking((on) => on ?? false);
        setUrl(message.url);
      } else if (message.k === 'nav') setUrl(message.url);
      else if (message.k === 'pick') setPicking(message.on);
      else if (message.k === 'picked') {
        setPicking(false);
        setPicked(message.picked);
      } else opened(message.url);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frame, origin]);

  const post = (on: boolean) => {
    if (origin !== null) frame.current?.contentWindow?.postMessage({ type: 'tk:pick', on }, origin);
  };

  return {
    picking,
    picked,
    /** The page's address in the slot, as its bridge last said; null before it did. */
    url,
    togglePick: () => {
      if (picking === null) return;
      const next = !picking;
      setPicking(next);
      if (next) setPicked(null);
      post(next);
    },
    endPick: () => {
      setPicked(null);
      if (picking) {
        setPicking(false);
        post(false);
      }
    },
    /** A new document in the frame: its bridge says hello again. */
    onFrameLoad: () => {
      setPicking(null);
      setPicked(null);
    },
  };
};
