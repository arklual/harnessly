import { toast } from 'sonner';
import { copyToClipboard } from '@/lib/clipboard';
import { conversationUrl } from '@/lib/hl-conversation-url';

export const copyConversationLink = async (key: string) => {
  const copied = await copyToClipboard(conversationUrl(window.location.origin, key));
  if (copied) toast.success('Ссылка скопирована');
  else toast.error('Не удалось скопировать ссылку');
};
