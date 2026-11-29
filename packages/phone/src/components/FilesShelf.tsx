// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
//
// The holding shelf in Files. Clear unused moves files here instead of
// deleting them; each waits its days out where they can see it and put it back,
// then goes on its own.
import React, { useEffect, useState } from 'react';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { Paginator, usePaged } from './Paginator';
import { cn } from '../lib/utils';
import { apiFetch } from '../aerie';

interface ShelfItem {
  fileId: string;
  filename: string;
  ext: string;
  size: number;
  shelvedAt: string;
  goesAt: string;
  daysLeft: number;
  /** Set when the same bytes are still in the house: a spare copy. */
  spareOf?: string | null;
  madeAt?: string;
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.webm']);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface Props {
  colors: { panelBg: string; panelBorder: string; textMain: string; textMuted: string; accent: string; accentInk: string };
  /** Something came back into the house; the main list should reload. */
  onRestored: () => void;
  /** How many are on the shelf, for the tab and the counts line. */
  onCount?: (n: number) => void;
}

export function FilesShelf({ colors, onRestored, onCount }: Props) {
  const [items, setItems] = useState<ShelfItem[] | null>(null);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState<null | 'restore' | 'drop' | 'spares'>(null);
  const [error, setError] = useState<string | null>(null);
  const [looking, setLooking] = useState<ShelfItem | null>(null);
  const [dropAsk, setDropAsk] = useState<string | null>(null);
  const { visible, page, setPage, pageCount } = usePaged(items ?? []);

  async function load() {
    try {
      const res = await apiFetch('/api/files/shelf');
      if (!res.ok) throw new Error('The shelf did not answer');
      const data = await res.json();
      setItems(data.items || []);
      setDays(data.days || 30);
      onCount?.((data.items || []).length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The shelf did not answer');
      setItems([]);
    }
  }

  useEffect(() => { void load(); }, []);

  async function act(kind: 'restore' | 'drop', ids: string[], key: string) {
    setBusy(key);
    setError(null);
    try {
      const res = await apiFetch(`/api/files/shelf/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error(kind === 'restore' ? 'Could not put that back' : 'Could not let that go');
      await load();
      if (kind === 'restore') onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(null);
      setConfirmAll(null);
    }
  }

  const spares = (items ?? []).filter((i) => i.spareOf);
  const card = cn('rounded-2xl border', colors.panelBg, colors.panelBorder);
  const quiet = cn('flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px]', colors.panelBorder, colors.textMain);

  if (!items) {
    return <div className={cn(card, 'text-xs py-6 text-center', colors.textMuted)}>Loading the shelf…</div>;
  }

  return (
    <div className="space-y-2">
      <div className={cn(card, 'p-3 text-[12px] leading-relaxed', colors.textMuted)}>
        <p>
          Clear unused puts files here instead of deleting them. Each one waits {days} days, out of the house but still
          here to look at and put back, and then goes on its own.
        </p>
        {items.length > 0 && (
          <p className="mt-2">
            A file marked spare copy has a twin, the very same bytes, still on one of your messages, so nothing is lost when it goes.
            {spares.length > 0 ? ` ${spares.length} of these are spares.` : ''}
          </p>
        )}
        {items.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={colors.textMain}>{items.length} on the shelf</span>
            {confirmAll ? (
              <>
                <button
                  onClick={() => void act(confirmAll === 'restore' ? 'restore' : 'drop', (confirmAll === 'spares' ? spares : items).map((i) => i.fileId), 'all')}
                  disabled={busy === 'all'}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                  style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}
                >
                  {busy === 'all' ? <Loader2 size={11} className="animate-spin" /> : confirmAll === 'restore' ? `Yes, put all ${items.length} back` : confirmAll === 'spares' ? `Yes, let the ${spares.length} spares go` : `Yes, let all ${items.length} go now`}
                </button>
                <button onClick={() => setConfirmAll(null)} className={cn('px-2 py-1 text-[11px]', colors.textMuted)}>Cancel</button>
              </>
            ) : (
              <>
                {spares.length > 0 && (
                  <button onClick={() => setConfirmAll('spares')} className={quiet}><Trash2 size={11} /> Let the {spares.length} spares go</button>
                )}
                <button onClick={() => setConfirmAll('restore')} className={quiet}><RotateCcw size={11} /> Put all back</button>
                <button onClick={() => setConfirmAll('drop')} className={cn(quiet, colors.textMuted)}><Trash2 size={11} /> Let all go now</button>
              </>
            )}
          </div>
        )}
        {error && <p className="mt-2" style={{ color: colors.accentInk }}>{error}</p>}
      </div>

      {items.length === 0 ? (
        <div className={cn(card, 'text-xs py-6 text-center', colors.textMuted)}>Nothing on the shelf.</div>
      ) : (
        <>
          {visible.map((item) => {
            const src = `/api/files/shelf/${item.fileId}/raw`;
            const isImage = IMAGE_EXTS.has(item.ext.toLowerCase());
            const isAudio = AUDIO_EXTS.has(item.ext.toLowerCase());
            return (
              <div key={item.fileId} className={cn(card, 'flex gap-3 p-3')}>
                {isImage && (
                  <button onClick={() => setLooking(item)} className="shrink-0 self-start overflow-hidden rounded-xl" aria-label={`Look at ${item.filename}`}>
                    <img src={`${src}?w=256`} alt="" loading="lazy" className="h-20 w-20 object-cover" />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <div className={cn('truncate text-sm', colors.textMain)}>{item.filename}</div>
                  <div className={cn('mt-1 text-[11px]', colors.textMuted)}>
                    {item.madeAt ? `From ${new Date(item.madeAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ` : ''}{formatSize(item.size)} · <span style={{ color: colors.accentInk }}>{item.daysLeft === 1 ? '1 day left' : `${item.daysLeft} days left`}</span>
                  </div>
                  <div className={cn('mt-1 text-[11px]', colors.textMuted)}>
                    {item.spareOf ? 'Spare copy: the same one is still on a message.' : 'Only copy.'}
                  </div>
                  {isAudio && <audio src={src} controls preload="none" className="mt-2 w-full" />}
                  <div className="mt-2 flex items-center gap-2">
                    <button onClick={() => void act('restore', [item.fileId], item.fileId)} disabled={busy === item.fileId} className={quiet}>
                      {busy === item.fileId ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />} Put back
                    </button>
                    {dropAsk === item.fileId ? (
                      <>
                        <button onClick={() => void act('drop', [item.fileId], `drop-${item.fileId}`)} disabled={busy === `drop-${item.fileId}`} className="rounded-lg px-2.5 py-1 text-[11px] font-semibold" style={{ background: 'var(--aerie-selected-fill)', color: 'var(--aerie-on-accent)' }}>
                          Yes, for good
                        </button>
                        <button onClick={() => setDropAsk(null)} className={cn('px-2 py-1 text-[11px]', colors.textMuted)}>Cancel</button>
                      </>
                    ) : (
                      <button onClick={() => setDropAsk(item.fileId)} className={cn('rounded-lg px-2.5 py-1 text-[11px]', colors.textMuted)}>
                        Let go now
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <Paginator page={page} pageCount={pageCount} onPage={setPage} colors={colors as never} />
        </>
      )}

      {looking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setLooking(null)}>
          <div className={cn(card, 'w-full max-w-md p-4')} onClick={(e) => e.stopPropagation()}>
            <div className={cn('mb-3 truncate text-sm font-medium', colors.textMain)}>{looking.filename}</div>
            <img src={`/api/files/shelf/${looking.fileId}/raw`} alt={looking.filename} className="max-h-[60vh] w-full rounded-xl object-contain" />
            <div className="mt-3 flex gap-2">
              <button onClick={() => { const id = looking.fileId; setLooking(null); void act('restore', [id], id); }} className={quiet}>
                <RotateCcw size={11} /> Put back
              </button>
              <button onClick={() => setLooking(null)} className={cn('px-2 py-1 text-[11px]', colors.textMuted)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
