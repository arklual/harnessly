// xterm over the runtime's terminal socket (README §39): the shared body of the agent's terminal and the own shells
// of the right pane. The socket comes back after a drop while the terminal is shown.
import { useEffect } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';

const HEARTBEAT_MS = 30_000;
const RETRY_MS = 2000;

/** The terminal socket's frames (README §39): 0x00 keys, 0x01 output, 0x02 size, 0x03 heartbeat. */
const FRAME = { input: 0, output: 1, resize: 2, beat: 3 } as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const frame = (kind: number, body: Uint8Array): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(body.length + 1);
  out[0] = kind;
  out.set(body, 1);
  return out;
};

const resizeFrame = (cols: number, rows: number) => {
  const out = new Uint8Array(5);
  const view = new DataView(out.buffer);
  out[0] = FRAME.resize;
  view.setUint16(1, cols);
  view.setUint16(3, rows);
  return out;
};

/** One socket per open terminal; it comes back after a drop while the panel is open. */
export const useTerminalSocket = (
  open: boolean,
  url: string,
  host: React.RefObject<HTMLDivElement | null>,
) => {
  useEffect(() => {
    const el = host.current;
    if (!open || !el) return;
    const term = new Terminal({
      fontFamily: getComputedStyle(el).fontFamily,
      fontSize: 12.5,
      lineHeight: 1.25,
      cursorBlink: true,
      allowTransparency: true,
      theme: {
        background: '#141319',
        foreground: '#e6e4ee',
        cursor: '#f4f3f8',
        selectionBackground: 'rgba(255,255,255,0.18)',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    let socket: WebSocket | null = null;
    let beat = 0;
    let retry = 0;
    let closed = false;
    const send = (data: Uint8Array<ArrayBuffer>) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(data);
    };
    const connect = () => {
      const ws = new WebSocket(`${url}&cols=${term.cols}&rows=${term.rows}`);
      ws.binaryType = 'arraybuffer';
      socket = ws;
      ws.onopen = () => {
        send(resizeFrame(term.cols, term.rows));
        beat = window.setInterval(() => send(new Uint8Array([FRAME.beat])), HEARTBEAT_MS);
      };
      ws.onmessage = (event) => {
        const data = new Uint8Array(event.data as ArrayBuffer);
        if (data[0] === FRAME.output) term.write(decoder.decode(data.subarray(1), { stream: true }));
      };
      ws.onclose = () => {
        window.clearInterval(beat);
        if (!closed) retry = window.setTimeout(connect, RETRY_MS);
      };
    };
    connect();
    const input = term.onData((keys) => send(frame(FRAME.input, encoder.encode(keys))));
    const observer = new ResizeObserver(() => {
      fit.fit();
      send(resizeFrame(term.cols, term.rows));
    });
    observer.observe(el);
    term.focus();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      window.clearInterval(beat);
      observer.disconnect();
      input.dispose();
      socket?.close();
      term.dispose();
    };
  }, [open, url, host]);
};
