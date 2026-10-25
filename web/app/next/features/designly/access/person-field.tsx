// A person by name or address: the field asks the gateway's people search (the one the documents use for «@») as
// the person types and offers the hits under it. An address typed in full is taken as it is.
import { useEffect, useState } from 'react';
import { searchPeople, type IPersonHit } from '@/next/features/designly/access/api';
import { usePresence } from '@/next/ui/presence';
import { t } from '@/next/i18n';

const ASK_MS = 200;
const OUT_MS = 160;

interface IPersonFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

const PersonField = ({ label, placeholder, value, onChange, disabled = false }: IPersonFieldProps) => {
  const [hits, setHits] = useState<IPersonHit[] | null>(null);
  const query = value.trim();

  useEffect(() => {
    if (query.length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      searchPeople(query, abort.signal).then(setHits, () => undefined);
    }, ASK_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query]);

  // A pick ends the list; so does a short query.
  const shown =
    query.length >= 2 && hits && hits.length > 0 && !hits.some((h) => h.id === query) ? hits : null;
  const list = usePresence(shown, OUT_MS);

  return (
    <div className="hx-acc-find">
      <input
        className="hx-create__in hx-acc-in"
        type="text"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {list.value && (
        <div
          className="hx-acc-hits"
          data-state={list.state}
          role="listbox"
          aria-label={t('next.access.hits')}
        >
          {list.value.map((hit) => (
            <button
              key={hit.id}
              type="button"
              role="option"
              aria-selected={false}
              className="hx-option"
              onClick={() => onChange(hit.id)}
            >
              <span className="hx-option__text">
                <span className="hx-option__name">{hit.name}</span>
                <span className="hx-option__desc">{hit.id}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default PersonField;
