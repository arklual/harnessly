// The sidebar's designs at work on the open machine: the library as the last read left it at once, then read anew when
// the machine changes, the link comes back or the person goes to Sinopia Design (`fresh` changes). null until the
// first read; a failed read keeps what is shown.
import { useEffect, useMemo, useState } from 'react';
import { fetchLibrary, keptLibrary, type IDesign } from '@/next/features/designly/api';
import { workingDesigns, type IWorkingDesign } from '@/next/features/designly/working';
import { useLinkRestored } from '@/next/stores/connection';
import type { MachineId } from '@/next/protocol/v2';

export const useWorkingDesigns = (
  machine: MachineId | null,
  fresh: unknown,
): readonly IWorkingDesign[] | null => {
  const [read, setRead] = useState<{ machine: MachineId; designs: readonly IDesign[] } | null>(null);
  const restored = useLinkRestored(machine);
  useEffect(() => {
    if (machine === null) return;
    const abort = new AbortController();
    fetchLibrary(machine, abort.signal).then(
      (library) => setRead({ machine, designs: library.designs }),
      () => undefined,
    );
    return () => abort.abort();
  }, [machine, restored, fresh]);
  const designs = designsOf(machine, read);
  return useMemo(() => (designs === null ? null : workingDesigns(designs)), [designs]);
};

/** This machine's own read, else what the last read of its library left, else nothing yet. */
const designsOf = (
  machine: MachineId | null,
  read: { machine: MachineId; designs: readonly IDesign[] } | null,
): readonly IDesign[] | null => {
  if (machine === null) return null;
  if (read?.machine === machine) return read.designs;
  return keptLibrary(machine)?.designs ?? null;
};
