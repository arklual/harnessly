import { isValidElement, useRef, useState, type HTMLAttributes, type ReactElement } from 'react';
import { Check, Copy, Code2 } from 'lucide-react';
import { toast } from 'sonner';

export default function MessageCodeBlock({ children }: HTMLAttributes<HTMLPreElement>) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current?.textContent ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Не удалось скопировать код');
    }
  }
  const language = isValidElement(children)
    ? String((children as ReactElement<{ className?: string }>).props.className ?? '').match(
        /language-([\w+-]+)/,
      )?.[1]
    : undefined;
  return (
    <div className="message-code">
      <div className="message-code-toolbar">
        <span>
          <Code2 size={13} />
          {language ?? 'Код'}
        </span>
        <button type="button" onClick={copy} aria-label={copied ? 'Код скопирован' : 'Скопировать код'}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Скопировано' : 'Копировать'}
        </button>
      </div>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}
