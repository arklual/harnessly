// «Сделано в этом чате» (.hx-made): above the tools, what the chat made, opened or changed. A row of pictures the agent
// looked at, then a card for each document, board and design, newest first. It says nothing of counts or marks. Until
// the chat has said what there is nothing shows (a skeleton only for a slow answer); with nothing made the block is not
// there at all, and it leaves with an exit when what it shows goes.
import { useMemo, useState } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import ImageView, { type IImageViewItem } from '@/next/ui/image-view';
import { usePresence } from '@/next/ui/presence';
import { Skeleton, useDelayed } from '@/next/ui/skeleton';

const EXIT_MS = 300;
const SKELETON_PICS = [0, 1, 2] as const;
/** The cards a block stands in for while the chat has not said what it made: the slots keep the final size. */
const SKELETON_CARDS = [0, 1, 2] as const;

export interface IMadePicture {
  id: string;
  name: string;
  src: string;
  /** Who looked at it and when, a line under it in the full view. */
  caption?: string;
}

export interface IMadeCard {
  id: string;
  /** The icon of its kind. */
  icon: string;
  title: string;
  /** Its name is still being read: a bar stands in for it. */
  pending: boolean;
  /** Where it lives, short: the host of a link, the kind of a design. */
  about: string;
}

export interface IMadeBlockProps {
  /** Newest first; null until the chat has said. */
  pictures: readonly IMadePicture[] | null;
  /** Newest first; null until the chat has said. */
  cards: readonly IMadeCard[] | null;
  onOpen: (card: IMadeCard) => void;
}

interface IShown {
  pictures: readonly IMadePicture[];
  cards: readonly IMadeCard[];
}

const Pic = ({ picture, onOpen }: { picture: IMadePicture; onOpen: () => void }) => {
  const [state, setState] = useState<'loading' | 'ready' | 'broken'>('loading');
  return (
    <button
      type="button"
      className="hx-made__pic"
      data-state={state}
      aria-label={picture.name}
      onClick={onOpen}
    >
      <img
        className="hx-made__img"
        src={picture.src}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={() => setState('ready')}
        onError={() => setState('broken')}
      />
      {state === 'broken' && <Icon name="image" className="hx-made__gone" />}
    </button>
  );
};

const Content = ({ shown, onOpen }: { shown: IShown; onOpen: IMadeBlockProps['onOpen'] }) => {
  const { pictures, cards } = shown;
  const [viewing, setViewing] = useState<string | null>(null);
  const at = viewing === null ? -1 : pictures.findIndex((x) => x.id === viewing);
  const current = at >= 0 ? pictures[at] : null;
  const item: IImageViewItem | null = current
    ? { src: current.src, name: current.name, caption: current.caption }
    : null;
  const step = (delta: 1 | -1) => {
    if (at < 0) return;
    setViewing(pictures[(at + delta + pictures.length) % pictures.length].id);
  };
  return (
    <>
      {pictures.length > 0 && (
        <div className="hx-made__pics">
          {pictures.map((x) => (
            <Pic key={x.id} picture={x} onOpen={() => setViewing(x.id)} />
          ))}
        </div>
      )}
      {cards.length > 0 && (
        <ul className="hx-made__list">
          {cards.map((x) => (
            <li key={x.id}>
              <button type="button" className="hx-made__card" onClick={() => onOpen(x)}>
                <span className="hx-tl__ico">
                  <Icon name={x.icon} />
                </span>
                <span className="hx-made__text">
                  {x.pending ? (
                    <Skeleton className="hx-made__name-sk" />
                  ) : (
                    <span className="hx-made__name">{x.title}</span>
                  )}
                  {x.about && <span className="hx-made__about">{x.about}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ImageView
        item={item}
        onClose={() => setViewing(null)}
        position={at >= 0 ? { at: at + 1, of: pictures.length } : undefined}
        onStep={step}
      />
    </>
  );
};

const MadeBlock = ({ pictures, cards, onOpen }: IMadeBlockProps) => {
  const loading = pictures === null || cards === null;
  const has = !loading && (pictures.length > 0 || cards.length > 0);
  const content = useMemo<IShown | null>(() => (has ? { pictures, cards } : null), [has, pictures, cards]);
  // What is shown stays while the block leaves.
  const { value, state } = usePresence(content, EXIT_MS);
  const waited = useDelayed(loading);
  if (loading ? !waited : !value) return null;
  return (
    <section className="hx-made" data-state={state} aria-label={t('next.made.title')}>
      <div className="hx-made__clip">
        <div className="hx-made__body">
          <h3 className="hx-made__ttl">{t('next.made.title')}</h3>
          {value ? (
            <Content shown={value} onOpen={onOpen} />
          ) : (
            <div className="hx-made__wait" aria-busy="true">
              <div className="hx-made__pics">
                {SKELETON_PICS.map((i) => (
                  <Skeleton key={i} className="hx-made__sk" />
                ))}
              </div>
              <ul className="hx-made__list">
                {SKELETON_CARDS.map((i) => (
                  <li key={i}>
                    <Skeleton className="hx-made__card-sk" />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default MadeBlock;
