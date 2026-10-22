/** The prefix every API call and socket of the page takes: what the runtime put in <meta name="api-base">. */
export function apiBase(): string {
  if (typeof document === 'undefined') return '';
  const v = document.querySelector('meta[name="api-base"]')?.getAttribute('content') ?? '';
  return v.replace(/\/+$/, '');
}

/**
 * A page opened for one machine of a fleet (`?machine=` in its address, as a machine's frame is) keeps every call
 * on that machine: a front that routes by the parameter would otherwise send them to the default one.
 */
function withPageMachine(path: string): string {
  if (typeof window === 'undefined') return path;
  const machine = new URLSearchParams(window.location.search).get('machine');
  if (!machine) return path;
  const hashAt = path.indexOf('#');
  const hash = hashAt < 0 ? '' : path.slice(hashAt);
  const rest = hashAt < 0 ? path : path.slice(0, hashAt);
  const queryAt = rest.indexOf('?');
  const params = new URLSearchParams(queryAt < 0 ? '' : rest.slice(queryAt + 1));
  if (params.has('machine')) return path;
  params.set('machine', machine);
  return `${queryAt < 0 ? rest : rest.slice(0, queryAt)}?${params}${hash}`;
}

export function apiUrl(path: string): string {
  return apiBase() + withPageMachine(path);
}

/** The socket URL of an API path on this page's host. */
export function socketUrl(path: string, loc: Pick<Location, 'protocol' | 'host'> = window.location): string {
  const scheme = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${loc.host}${apiUrl(path)}`;
}

/** The prefix of the platform's own routes (RUNTIME_PLATFORM_API on the runtime). */
export function platformApi(): string {
  if (typeof document === 'undefined') return '/api/platform';
  const v = document.querySelector('meta[name="platform-api"]')?.getAttribute('content') || '/api/platform';
  return v.replace(/\/+$/, '');
}
