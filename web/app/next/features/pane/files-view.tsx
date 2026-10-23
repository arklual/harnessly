// The chat's folder (.hx-disk): crumbs from the folder's root, folders first, then files; a text file opens in place
// with its lines numbered, the crumbs lead back. What cannot be shown (a picture, a binary) says why.
import Icon from '@/next/ui/icon';
import type { DirListing, FileContent } from '@/next/protocol/v2';
import { t } from '@/next/i18n';

export interface IFilesViewProps {
  root: string;
  /** The folder or file on screen, relative to the root ('' is the root). */
  path: string;
  /** null while it loads. */
  listing: DirListing | null;
  file: FileContent | null;
  error: string | null;
  onOpen: (path: string, kind: 'file' | 'directory') => void;
}

const crumbsOf = (path: string) => {
  const parts = path.split('/').filter(Boolean);
  return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join('/') }));
};

const FilesView = ({ root, path, listing, file, error, onOpen }: IFilesViewProps) => {
  const crumbs = [{ name: root.split('/').filter(Boolean).pop() ?? root, path: '' }, ...crumbsOf(path)];
  return (
    <div className="hx-tv" data-tool="disk">
      <div className="hx-disk">
        <div className="hx-disk__crumbs">
          {crumbs.map((c, i) => (
            <span key={c.path} className="hx-disk__step">
              <button
                type="button"
                className="hx-disk__crumb"
                aria-current={i === crumbs.length - 1}
                onClick={() => onOpen(c.path, 'directory')}
              >
                {c.name}
              </button>
              {i < crumbs.length - 1 && <Icon name="chevron-right" size="sm" />}
            </span>
          ))}
        </div>
        {error !== null && <div className="hx-tv__empty">{error}</div>}
        {error === null && listing === null && file === null && (
          <div role="status" aria-label={t('next.files.loading')}>
            <span className="hx-sk hx-plan__sk" />
            <span className="hx-sk hx-plan__sk" />
          </div>
        )}
        {error === null && file !== null && (
          <div className="hx-code hx-pane__code">
            <div className="hx-code__body">
              {file.content.split('\n').map((line, i) => (
                // The lines of a file have no ids; their place is what they are.
                <div key={i} className="hx-code__line">
                  <span className="hx-code__ln">{i + 1}</span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {error === null &&
          listing?.entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              className="hx-tv__row"
              onClick={() => onOpen(entry.path, entry.kind)}
            >
              <Icon name={entry.kind === 'directory' ? 'folder' : 'file-text'} size="sm" />
              <span className="hx-tv__main">
                <span className="hx-tv__name">{entry.name}</span>
              </span>
            </button>
          ))}
        {error === null && listing?.entries.length === 0 && (
          <div className="hx-tv__empty">{t('next.files.empty')}</div>
        )}
        {error === null && listing?.truncated && (
          <div className="hx-tv__note">{t('next.files.truncated')}</div>
        )}
      </div>
    </div>
  );
};

export default FilesView;
