import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import dynamic from 'next/dynamic';
import { ChevronRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { loadCheckpointDiff, rewindTo } from '@/lib/checkpoint-client';
import { summarizeFiles, type TCheckpointView } from '@/lib/hl-checkpoint-match';
import type { ICheckpointDiff, ICheckpointFile } from '@/types/server/hl-checkpoints';
import { pluralRu } from '@/lib/turn-format';
import { cn } from '@/lib/utils';

const DiffFileList = dynamic(() => import('@/components/workspace/diff-file-list'), { ssr: false });

const FILE_FORMS = ['файл', 'файла', 'файлов'] as const;
const STATUS_LABEL: Record<ICheckpointFile['status'], string> = {
  A: 'вернётся',
  D: 'удалится',
  M: 'изменится',
  T: 'изменится',
};

interface IRewindDialogProps {
  tabId: string;
  sessionName?: string;
  checkpoint: TCheckpointView;
  /** `undo`: the target is the snapshot taken before an earlier rewind. */
  mode: 'rewind' | 'undo';
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type TPreview =
  { state: 'loading' } | { state: 'failed'; error: string } | { state: 'ready'; diff: ICheckpointDiff };

const Summary = ({ files }: { files: readonly ICheckpointFile[] }) => {
  const sum = summarizeFiles(files);
  const parts = [
    sum.changed > 0 && `изменится ${sum.changed}`,
    sum.restored > 0 && `вернётся ${sum.restored}`,
    sum.removed > 0 && `удалится ${sum.removed}`,
  ].filter(Boolean);
  return (
    <p className="tw-checkpoint-summary">
      <strong>{pluralRu(files.length, FILE_FORMS)}</strong>
      <span>{parts.join(' · ')}</span>
      <span className="tw-repo-stat">
        <span className="tw-diff-add">+{sum.additions}</span>
        <span className="tw-diff-del">−{sum.deletions}</span>
      </span>
    </p>
  );
};

const CheckpointRewindDialog = ({
  tabId,
  sessionName,
  checkpoint,
  mode,
  open,
  onOpenChange,
}: IRewindDialogProps) => {
  const [preview, setPreview] = useState<TPreview>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [showDiff, setShowDiff] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadCheckpointDiff(tabId, checkpoint.id).then((result) => {
      if (alive)
        setPreview(
          result.ok ? { state: 'ready', diff: result.diff } : { state: 'failed', error: result.error },
        );
    });
    return () => {
      alive = false;
    };
  }, [tabId, checkpoint.id, attempt]);

  const retry = () => {
    setPreview({ state: 'loading' });
    setAttempt((n) => n + 1);
  };

  const files = useMemo(() => (preview.state === 'ready' ? preview.diff.files : []), [preview]);
  const time = dayjs(checkpoint.at).format('HH:mm');

  const confirm = async () => {
    setSubmitting(true);
    const result = await rewindTo(tabId, checkpoint.id);
    setSubmitting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onOpenChange(false);
    const { changed, skipped } = result.done;
    toast.success(
      `${mode === 'undo' ? 'Откат отменён' : 'Рабочая копия возвращена'}: ${pluralRu(changed.length, FILE_FORMS)}`,
    );
    if (skipped.length > 0)
      toast.warning(`${pluralRu(skipped.length, FILE_FORMS)} пропущено: их изменили во время отката`);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <DialogContent className="tw-checkpoint-dialog">
        <DialogHeader>
          <DialogTitle>{mode === 'undo' ? 'Отменить откат?' : 'Откатить к этому месту?'}</DialogTitle>
          <DialogDescription>
            {mode === 'undo'
              ? `Файлы вернутся к состоянию до отката, на ${time}.`
              : `Файлы вернутся к состоянию на конец хода, ${time}. Текущее состояние сначала сохранится, откат можно будет отменить.`}
          </DialogDescription>
        </DialogHeader>

        <div className="tw-checkpoint-body">
          {preview.state === 'loading' && (
            <p className="tw-inspector-muted">
              <Loader2 className="tw-inline-spin" /> Сравниваем с текущим состоянием…
            </p>
          )}
          {preview.state === 'failed' && (
            <p className="tw-checkpoint-error" role="alert">
              {preview.error}{' '}
              <button type="button" onClick={retry}>
                Повторить
              </button>
            </p>
          )}
          {preview.state === 'ready' && files.length === 0 && (
            <p className="tw-inspector-muted">
              Рабочая копия уже совпадает с этой точкой, откатывать нечего.
            </p>
          )}
          {preview.state === 'ready' && files.length > 0 && (
            <>
              <Summary files={files} />
              <ul className="tw-checkpoint-files">
                {files.map((file) => (
                  <li key={file.path}>
                    <span className="tw-checkpoint-status" data-status={file.status}>
                      {STATUS_LABEL[file.status]}
                    </span>
                    <code title={file.path}>{file.path}</code>
                    <span className="tw-repo-stat">
                      <span className="tw-diff-add">+{file.additions}</span>
                      <span className="tw-diff-del">−{file.deletions}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {preview.diff.truncated && (
                <p className="tw-inspector-muted">
                  Изменений много, дифф показан не весь. Откатятся все файлы из списка.
                </p>
              )}
              <button
                type="button"
                className="tw-turn-toggle"
                aria-expanded={showDiff}
                onClick={() => setShowDiff((value) => !value)}
              >
                <ChevronRight
                  size={13}
                  className={cn('tw-turn-chevron', showDiff && 'tw-checkpoint-chevron-open')}
                />
                <span>{showDiff ? 'Скрыть изменения' : 'Показать изменения'}</span>
              </button>
              {showDiff && (
                <div className="tw-repo-diff">
                  <DiffFileList
                    diff={preview.diff.diff}
                    viewMode="unified"
                    sessionName={sessionName ?? ''}
                    loadContent={false}
                  />
                </div>
              )}
            </>
          )}
          <p className="tw-checkpoint-note-text">
            Откатываются только файлы папки чата. Коммиты и ветки, базы данных, запущенные процессы и
            отправленные запросы остаются как есть.
            {mode === 'rewind' && ' Агент про откат не узнает сам: напишите ему.'}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            Отмена
          </Button>
          <Button
            onClick={() => void confirm()}
            disabled={preview.state !== 'ready' || files.length === 0 || submitting}
          >
            {submitting && <Loader2 className="tw-inline-spin" />}
            {mode === 'undo' ? 'Отменить откат' : 'Откатить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CheckpointRewindDialog;
