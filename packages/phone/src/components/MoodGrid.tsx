// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The mood board, the same in the chat's picker sheet and the Mood Ring app: the stones in plain rows, kinds kept
// together, then the moods they saved, then New. Edit turns a tap into
// changing a stone instead of wearing it: a preset gets their own emoji and colors, a saved mood can change or go.
import { useEffect, useState } from 'react';
import { Pencil, Check } from 'lucide-react';
import { CUSTOM_KEY, MOODS, boardMoods, customMood, type Mood } from '../lib/mood-ring';
import { BOARD_EVENT, cachedBoard, loadBoard, newSavedId, saveBoard, type MoodBoard } from '../lib/mood-board';
import { MoodSwatch, MoodWord } from './MoodSwatch';
import { CustomMoodBuilder, CustomMoodTile, type BuilderMode } from './CustomMoodBuilder';

type Editing = { mode: BuilderMode; mood: Mood | null; savedId?: string } | null;

export function MoodGrid({ current, onPick, colors, onBuildingChange }: {
  current: Mood | null;
  /** Wear this mood. */
  onPick: (m: Mood) => void;
  colors: Record<string, string | undefined>;
  /** Told when the builder opens or closes, so the sheet can hide what sits under the board. */
  onBuildingChange?: (building: boolean) => void;
}) {
  const [board, setBoard] = useState<MoodBoard>(() => cachedBoard());
  const [editMode, setEditMode] = useState(false);
  const [editing, setEditingRaw] = useState<Editing>(null);
  const [note, setNote] = useState<string | null>(null);
  const setEditing = (e: Editing) => { setEditingRaw(e); onBuildingChange?.(!!e); };

  useEffect(() => {
    void loadBoard().then(setBoard);
    const sync = () => setBoard(cachedBoard());
    window.addEventListener(BOARD_EVENT, sync);
    return () => window.removeEventListener(BOARD_EVENT, sync);
  }, []);

  const keep = async (next: MoodBoard) => {
    setBoard(next);
    const ok = await saveBoard(next);
    setNote(ok ? null : 'Kept on this phone. The house keeps it for your laptop too after its next restart.');
  };

  const savedMoods = board.saved.map((s) => ({ id: s.id, mood: customMood(s.word, s.emoji, s.stops) }));
  const isOn = (m: Mood) => !!current && current.key === m.key && (m.key !== CUSTOM_KEY || current.word === m.word);
  const muted = colors.textMuted ?? '';

  if (editing) {
    const { mode, mood, savedId } = editing;
    return (
      <CustomMoodBuilder
        key={`${mode}-${savedId ?? mood?.key ?? 'new'}`}
        initial={mood}
        mode={mode}
        colors={colors}
        onCancel={() => setEditing(null)}
        onSet={mode === 'preset' ? undefined : (m) => { setEditing(null); onPick(m); }}
        onSave={(m) => {
          setEditing(null);
          if (mode === 'preset' && mood) {
            // Saved back to exactly the house's own look, the stone simply has no override.
            const base = MOODS.find((x) => x.key === mood.key);
            const rest = { ...board.overrides }; delete rest[mood.key];
            const same = base && base.emoji === m.emoji && base.stops.every((c, i) => c === m.stops[i]);
            void keep({ ...board, overrides: same ? rest : { ...rest, [mood.key]: { emoji: m.emoji, stops: m.stops } } });
          } else if (mode === 'saved' && savedId) {
            void keep({ ...board, saved: board.saved.map((s) => (s.id === savedId ? { id: s.id, word: m.word, emoji: m.emoji, stops: m.stops } : s)) });
          } else {
            void keep({ ...board, saved: [...board.saved, { id: newSavedId(), word: m.word, emoji: m.emoji, stops: m.stops }] });
          }
        }}
        original={mode === 'preset' && mood ? MOODS.find((x) => x.key === mood.key) : undefined}
        onDelete={mode === 'saved' && savedId ? () => { setEditing(null); void keep({ ...board, saved: board.saved.filter((s) => s.id !== savedId) }); } : undefined}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-end px-1">
        <button type="button" onClick={() => setEditMode((v) => !v)} className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] ${muted}`} aria-pressed={editMode}>
          {editMode ? <Check size={13} /> : <Pencil size={13} />}
          {editMode ? 'Done' : 'Edit stones'}
        </button>
      </div>
      {editMode && <div className={`px-1 text-center text-[11px] ${muted}`}>Tap a stone to change its colors and emoji.</div>}
      <div className="grid grid-cols-5 gap-x-2 gap-y-3">
        {boardMoods().map((m) => (
          <button key={m.key} onClick={() => (editMode ? setEditing({ mode: 'preset', mood: m }) : onPick(m))} className="flex min-w-0 flex-col items-center gap-1" aria-pressed={!editMode && isOn(m)}>
            <MoodSwatch mood={m} selected={!editMode && isOn(m)} />
            <MoodWord word={m.word} className={muted} />
          </button>
        ))}
        {savedMoods.map(({ id, mood }) => (
          <button key={id} onClick={() => (editMode ? setEditing({ mode: 'saved', mood, savedId: id }) : onPick(mood))} className="flex min-w-0 flex-col items-center gap-1" aria-pressed={!editMode && isOn(mood)}>
            <MoodSwatch mood={mood} selected={!editMode && isOn(mood)} />
            <MoodWord word={mood.word} className={muted} />
          </button>
        ))}
        <CustomMoodTile current={current} onOpen={() => setEditing({ mode: 'new', mood: current })} colors={colors} savedWords={board.saved.map((s) => s.word)} />
      </div>
      {note && <div className={`px-1 text-center text-[11px] ${muted}`}>{note}</div>}
    </div>
  );
}
