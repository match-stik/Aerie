// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The person's mood ring, set from their own avatar:
// tap their picture anywhere it shows and this sheet comes up; the color becomes a ring around their picture and rides
// with their turns. It also keeps the phone's copy in step with the house when the app opens.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../aerie';
import { CUSTOM_KEY, MOOD_PICK_EVENT, cacheMood, cacheOurMoods, readMoodAnswer, readOurMoodsAnswer, type Mood } from '../lib/mood-ring';
import { MoodGrid } from './MoodGrid';
import { useMood } from '../lib/use-mood';

export function MoodPicker({ colors }: { colors: Record<string, string> }) {
  const mood = useMood();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  useEffect(() => {
    const show = () => { setNote(null); setBuilding(false); setOpen(true); };
    window.addEventListener(MOOD_PICK_EVENT, show);
    apiFetch('/api/mood').then((r) => (r.ok ? r.json() : undefined)).then((b) => {
      const m = readMoodAnswer(b);
      if (m !== undefined) cacheMood(m);
      const ours = readOurMoodsAnswer(b);
      if (ours) cacheOurMoods(ours);
    }).catch(() => {});
    return () => window.removeEventListener(MOOD_PICK_EVENT, show);
  }, []);

  const pick = async (m: Mood | null) => {
    cacheMood(m);
    try {
      const r = await apiFetch('/api/mood', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m ? (m.key === CUSTOM_KEY ? { key: m.key, word: m.word, emoji: m.emoji, stops: m.stops } : { key: m.key }) : { key: null }) });
      const got = readMoodAnswer(r.ok ? await r.json().catch(() => undefined) : undefined);
      if (got === undefined) throw new Error('old house');
      setOpen(false);
    } catch {
      setNote("Your ring has it, but your companions only see it after the house restarts.");
    }
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="mood-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] bg-black/60"
            onClick={() => setOpen(false)}
          />
          <motion.div
            key="mood-sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className={`aerie-picker-sheet fixed bottom-0 left-0 right-0 z-[91] rounded-t-3xl border-t p-4 pb-6 backdrop-blur-xl ${colors.panelBg ?? ''} ${colors.panelBorder ?? ''}`}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <span className={`text-xs font-bold uppercase tracking-widest ${colors.accentText ?? ''}`}>Your mood ring</span>
              <button onClick={() => setOpen(false)} className={`rounded-full p-1.5 opacity-60 hover:opacity-100 ${colors.textMuted ?? ''}`} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="mx-auto max-h-[60vh] max-w-md overflow-y-auto px-1 pb-1 pt-2">
              <MoodGrid current={mood} onPick={(m) => void pick(m)} onBuildingChange={setBuilding} colors={colors} />
            </div>
            {mood && !building && (
              <button onClick={() => pick(null)} className={`mx-auto mt-4 block w-full max-w-md rounded-[var(--shape-control)] border py-2 text-sm ${colors.panelBorder ?? ''} ${colors.textMain ?? ''}`} style={{ background: 'var(--aerie-inner-fill)' }}>
                Clear the ring
              </button>
            )}
            {note && <div className={`mt-3 text-center text-xs ${colors.textMuted ?? ''}`}>{note}</div>}
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
