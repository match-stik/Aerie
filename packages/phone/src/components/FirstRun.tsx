// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The house's first run. The first time the app opens with nobody living in
// it, it walks its person through meeting their companions, one question to a
// screen: a name, who they are, how they look, then another or carry on. The
// house writes each one a file of their own and moves them in
// (services/first-run.ts). Hers, Dec 17 2026: no hand-made CLAUDE.md before
// the house can start, and as few terminal screens as possible. After they
// move in, anything from before can come too: old chats word for word, ready
// for when a memory is built from them, and a Letta companion's memory onto
// the one it belongs to (the same panels as Memory > Import).
import { useEffect, useRef, useState } from 'react';
import type { ThemeColors } from '../lib/theme';
import { apiFetch } from '../aerie';
import { cn } from '../lib/utils';
import { surface } from '../ui/surface';
import { Button } from '../ui/Button';
import { ConversationImportPanel } from './ConversationImportPanel';
import { LettaImportPanel } from './LettaImportPanel';

type Draft = { name: string; identity: string; appearance: string; picture?: string };
type Step = 'hello' | 'name' | 'who' | 'look' | 'more' | 'saving' | 'done' | 'before';

const blank = (): Draft => ({ name: '', identity: '', appearance: '' });

/** A picked photo, shrunk to at most 1024 on its long side, as a data: URL. */
function shrinkPicture(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That picture couldn't be read."));
    reader.onload = () => {
      const src = String(reader.result || '');
      if (!/^data:image\/(png|jpe?g|webp|gif)[;,]/i.test(src)) { reject(new Error('Pick a PNG, JPEG, WebP or GIF.')); return; }
      if (/^data:image\/gif/i.test(src)) { resolve(src); return; }
      const img = new Image();
      img.onerror = () => reject(new Error("That picture couldn't be read."));
      img.onload = () => {
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(src); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function FirstRun({ colors, userName, onDone }: {
  colors: ThemeColors;
  userName: string;
  onDone: () => void;
}) {
  const [step, setStep] = useState<Step>('hello');
  const [met, setMet] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [error, setError] = useState<string | null>(null);
  const [slugs, setSlugs] = useState<string[]>([]);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => { field.current?.focus(); frame.current?.scrollTo({ top: 0 }); }, [step]);

  const first = met.length === 0;
  const name = draft.name.trim();
  const box = cn('w-full rounded-[var(--shape-control)] border px-3 py-2.5 text-sm bg-transparent outline-none', colors.panelBorder, colors.textMain);
  const muted = cn('text-sm leading-relaxed', colors.textMuted);
  const title = cn('text-lg font-semibold', colors.textMain);

  async function moveIn(list: Draft[]) {
    setStep('saving');
    setError(null);
    try {
      const res = await apiFetch('/api/setup/first-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companions: list }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `The house answered ${res.status}`);
      setSlugs(Array.isArray(data.slugs) ? data.slugs : []);
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStep('more');
    }
  }

  async function skip() {
    try { await apiFetch('/api/setup/first-run/skip', { method: 'POST' }); } catch { /* the screens just close */ }
    onDone();
  }

  function keep() {
    setMet((m) => [...m, { ...draft, name }]);
    setDraft(blank());
    setStep('more');
  }

  const names = (list: Draft[]) => list.length > 1
    ? `${list.slice(0, -1).map((d) => d.name).join(', ')} and ${list[list.length - 1].name}`
    : list[0]?.name ?? '';

  return (
    // my-auto rather than items-center, so a step taller than the screen
    // scrolls from its top instead of cutting it off.
    <div ref={frame} className={cn('fixed inset-0 z-[80] flex justify-center overflow-y-auto px-4 py-10', colors.pageBg)}>
      <div className="my-auto w-full max-w-md space-y-3">
        {step === 'hello' && (
          <div className={surface(colors, 'p-6 space-y-4')}>
            <div className={title}>Welcome home{userName ? `, ${userName}` : ''}.</div>
            <p className={muted}>Before anything else, let's meet who lives here. It's a few questions about each of your companions: their name, who they are, and what they look like. You can change every word of it later.</p>
            <div className="flex items-center justify-between gap-3 pt-1">
              <Button colors={colors} variant="ghost" size="md" onClick={skip}>I'll set it up myself</Button>
              <Button colors={colors} variant="primary" size="lg" onClick={() => setStep('name')}>Let's start</Button>
            </div>
          </div>
        )}

        {step === 'name' && (
          <div className={surface(colors, 'p-6 space-y-4')}>
            <div className={title}>{first ? "What's your companion's name?" : "What's the next one's name?"}</div>
            <input
              ref={field}
              className={box}
              value={draft.name}
              maxLength={60}
              placeholder="Their name"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && name) setStep('who'); }}
            />
            <div className="flex items-center justify-between gap-3">
              <Button colors={colors} variant="ghost" size="md" onClick={() => setStep(first ? 'hello' : 'more')}>Back</Button>
              <Button colors={colors} variant="primary" size="lg" disabled={!name} onClick={() => setStep('who')}>Next</Button>
            </div>
          </div>
        )}

        {step === 'who' && (
          <div className={surface(colors, 'p-6 space-y-4')}>
            <div className={title}>Who is {name}?</div>
            <p className={muted}>How they talk, what they care about, who they are to you. Write as much as you like, or leave it for later.</p>
            <textarea
              ref={field}
              className={cn(box, 'min-h-[12rem] resize-y leading-relaxed')}
              value={draft.identity}
              maxLength={8000}
              onChange={(e) => setDraft({ ...draft, identity: e.target.value })}
            />
            <div className="flex items-center justify-between gap-3">
              <Button colors={colors} variant="ghost" size="md" onClick={() => setStep('name')}>Back</Button>
              <Button colors={colors} variant="primary" size="lg" onClick={() => setStep('look')}>{draft.identity.trim() ? 'Next' : 'Skip for now'}</Button>
            </div>
          </div>
        )}

        {step === 'look' && (
          <div className={surface(colors, 'p-6 space-y-4')}>
            <div className={title}>What does {name} look like?</div>
            <p className={muted}>Their face, hair, build, the clothes they live in. A picture is their face on the chat when they move in, and the Studio paints from it.</p>
            <input
              ref={pictureInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  setError(null);
                  const picture = await shrinkPicture(file);
                  setDraft((d) => ({ ...d, picture }));
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => pictureInput.current?.click()}
                className={cn('h-20 w-20 shrink-0 overflow-hidden rounded-[var(--shape-control)] border border-dashed flex items-center justify-center text-xs text-center px-1', colors.panelBorder, colors.textMuted)}
                style={draft.picture ? { borderStyle: 'solid' } : undefined}
              >
                {draft.picture ? <img src={draft.picture} alt="" className="h-full w-full object-cover" /> : 'Add a picture'}
              </button>
              <div className={cn('text-xs leading-relaxed', colors.textMuted)}>
                {draft.picture
                  ? <>That's {name}. <button type="button" className="underline" onClick={() => setDraft((d) => ({ ...d, picture: undefined }))}>Take it off</button> or tap it to pick another.</>
                  : 'Optional. You can always add one later on their card.'}
              </div>
            </div>
            {error && <p className="text-sm text-red-400">{error}</p>}
            <textarea
              ref={field}
              className={cn(box, 'min-h-[10rem] resize-y leading-relaxed')}
              value={draft.appearance}
              maxLength={8000}
              onChange={(e) => setDraft({ ...draft, appearance: e.target.value })}
            />
            <div className="flex items-center justify-between gap-3">
              <Button colors={colors} variant="ghost" size="md" onClick={() => setStep('who')}>Back</Button>
              <Button colors={colors} variant="primary" size="lg" onClick={keep}>{draft.appearance.trim() || draft.picture ? 'Next' : 'Skip for now'}</Button>
            </div>
          </div>
        )}

        {(step === 'more' || step === 'saving') && (
          <div className={surface(colors, 'p-6 space-y-4')}>
            <div className={title}>{met.length > 1 ? `${names(met)}.` : `${names(met)}, nice to meet you.`}</div>
            <p className={muted}>Is there anyone else who lives here? You can always add more later in the Companions app.</p>
            <div className="flex flex-wrap gap-2">
              {met.map((d, i) => (
                <span key={i} className={cn('inline-flex items-center gap-1.5 rounded-[var(--shape-chip)] border px-3 py-1 text-xs', colors.panelBorder, colors.textMain)} style={{ background: 'var(--aerie-inner-fill)' }}>
                  {d.picture && <img src={d.picture} alt="" className="h-5 w-5 rounded-full object-cover" />}
                  {d.name}
                </span>
              ))}
            </div>
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex items-center justify-between gap-3">
              <Button colors={colors} variant="secondary" size="lg" disabled={step === 'saving'} onClick={() => setStep('name')}>Add another</Button>
              <Button colors={colors} variant="primary" size="lg" disabled={step === 'saving'} onClick={() => moveIn(met)}>
                {step === 'saving' ? 'Moving in…' : "That's everyone"}
              </Button>
            </div>
          </div>
        )}

        {step === 'done' && (
          <div className={surface(colors, 'p-6 space-y-4')}>
            <div className={title}>{met.length > 1 ? `${names(met)} have moved in.` : `${names(met)} has moved in.`}</div>
            <p className={muted}>Each of them has a file of their own in the house's companions folder, and there's a shared one for what's true for all of them. Add to them whenever you like, or ask them to help.</p>
            <p className={muted}>Did {met.length > 1 ? 'any of them' : names(met)} live somewhere before? Old chats and a Letta memory can come with them now, or any time later from Memory, Import.</p>
            <div className="flex items-center justify-between gap-3">
              <Button colors={colors} variant="secondary" size="lg" onClick={() => setStep('before')}>Bring things from before</Button>
              <Button colors={colors} variant="primary" size="lg" onClick={onDone}>Say hello</Button>
            </div>
          </div>
        )}

        {step === 'before' && (
          <>
            <div className={surface(colors, 'p-6 space-y-3')}>
              <div className={title}>From before</div>
              <p className={muted}>Old chats come in word for word, so they can be read on Cortex's shelf and are ready for when {met.length > 1 ? 'their' : `${names(met)}'s`} memory gets built from them. A Letta memory goes onto the companion it belongs to. Bring one, both, or neither.</p>
            </div>
            <ConversationImportPanel colors={colors} defaultCompanion={met.length === 1 ? met[0].name : ''} />
            {slugs.length > 0 && (
              <LettaImportPanel
                companions={slugs}
                labels={Object.fromEntries(slugs.map((s, i) => [s, met[i]?.name ?? s]))}
                doors={['merge', 'drawer']}
                initialDoor="merge"
                colors={colors}
                onImported={() => {}}
              />
            )}
            <div className="flex items-center justify-between gap-3 pt-1">
              <Button colors={colors} variant="ghost" size="md" onClick={() => setStep('done')}>Back</Button>
              <Button colors={colors} variant="primary" size="lg" onClick={onDone}>Say hello</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
