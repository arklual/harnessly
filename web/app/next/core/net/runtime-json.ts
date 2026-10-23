// The runtime's own JSON routes (the platform's and preview's, older than v2): a body on success, the runtime's
// refusal in its own words as a thrown RuntimeError otherwise.
import { runtimePath } from '@/next/core/net/machine';
import type { MachineId } from '@/next/protocol/v2';

/** The runtime's refusal in its own words, or the status when it gave none. */
export class RuntimeError extends Error {}

export const runtimeJson = async <T>(m: MachineId, path: `/${string}`, init?: RequestInit): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(runtimePath(path, m), { credentials: 'same-origin', ...init });
  } catch {
    throw new RuntimeError('network');
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const said = typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : '';
    throw new RuntimeError(said || `http ${res.status}`);
  }
  return body as T;
};

export const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
