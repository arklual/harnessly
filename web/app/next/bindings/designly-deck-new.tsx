// The create screen of a presentation over the machine: the agent that draws (the first ready one's first model, as
// Designly's start does without a picker), the request with the deck's settings and uploads, and the move into the
// project once the runtime made it. A refusal is said in a toast and the brief stays.
import { bindDesignConv } from '@/next/bindings/design-conv';
import { createDesign } from '@/next/features/designly/api';
import { designKey } from '@/next/features/designly/design-conv';
import DeckCreate, { type IDeckCreateInput } from '@/next/features/designly/deck/deck-create';
import { firstChoice, pickerAgents } from '@/next/features/composer/agents';
import type { MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { useMachine } from '@/next/stores/machines';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';

interface IDeckCreateViewProps {
  machine: MachineId;
}

const DeckCreateView = ({ machine }: IDeckCreateViewProps) => {
  const machineView = useMachine(machine);
  // A design starts through its own request, which has no backend profile: only the CLIs' own groups are offered.
  const ready = pickerAgents(machineView?.machine.agents ?? []).filter((a) => !a.profile && a.available);
  const choice = ready.length > 0 ? firstChoice(ready[0]) : null;

  const onCreate = async (input: IDeckCreateInput) => {
    try {
      const created = await createDesign(machine, {
        title: input.title,
        brief: input.brief,
        kind: 'slides',
        provider: choice?.provider ?? 'claude',
        model: choice?.model ?? null,
        effort: choice?.effort ?? null,
        designSystem: null,
        deck: input.deck,
        ...(input.attachmentIds.length > 0 ? { attachmentIds: input.attachmentIds } : {}),
      });
      // The chat that draws the new deck is the one its page opens on.
      bindDesignConv(designKey(machine, created.id), { id: created.conv, fresh: true });
      toast(t('next.designly.started', { title: input.title }));
      goTo({ kind: ROUTE.site, id: created.id });
    } catch (failure) {
      toast(t('next.designly.createFailed'), { tone: 'error', description: (failure as Error).message });
      throw failure;
    }
  };

  return <DeckCreate machine={machine} onBack={() => goTo({ kind: ROUTE.designly })} onCreate={onCreate} />;
};

export default DeckCreateView;
