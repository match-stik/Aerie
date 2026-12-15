// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Pause, shared by every real-time game in the arcade.
//
// P toggles it from a keyboard, the button in the corner of the field does it
// by touch, and the game pauses on its own when the window loses focus or the
// page is hidden, so a phone call or a tab switch never costs a run. Esc is
// left alone: the app uses it to step back out of the game.
//
// Each game asks its fixed-step clock whether it is paused (pausedRef), so a
// paused second is never counted on resume.
import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { cn } from '../../lib/utils';
import { isTypingTarget } from './gameKeys';
import { PANEL, PRIMARY } from './game-look';

interface PauseColors {
  panelBg: string;
  panelBorder: string;
  textMain: string;
  accent: string;
  accentText?: string;
}

/** `active` is true only while a run is actually going; anything else is never paused. */
export function useArcadePause(active: boolean) {
  const [paused, setPausedState] = useState(false);
  const pausedRef = useRef(false);
  const setPaused = useCallback((next: boolean) => {
    pausedRef.current = next;
    setPausedState(next);
  }, []);
  const toggle = useCallback(() => setPaused(!pausedRef.current), [setPaused]);

  // A run that ends, or hasn't started, takes the pause with it.
  useEffect(() => {
    if (!active) setPaused(false);
  }, [active, setPaused]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'p' && e.key !== 'P') return;
      if (e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      toggle();
    };
    const away = () => setPaused(true);
    const onVisibility = () => {
      if (document.hidden) setPaused(true);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, toggle, setPaused]);

  return { paused, pausedRef, setPaused, toggle };
}

// Pressing either button must not hand it keyboard focus: the game's own keys
// stand down while a button has focus, so the arrows would go dead after a
// mouse click on Pause. A keyboard user can still Tab to it.
const keepFocus = (e: MouseEvent) => e.preventDefault();
// The field under these takes a press as play (a boost, a throw); this one isn't.
const notPlay = (e: PointerEvent) => e.stopPropagation();

/** The round Pause / Resume button. The games put it in the slim score line
 *  above the field, so nothing sits over play; the
 *  default corner placement stays for anything that still wants it. */
export function PauseButton({ paused, onToggle, colors, className }: {
  paused: boolean;
  onToggle: () => void;
  colors: PauseColors;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      onMouseDown={keepFocus}
      onPointerDown={notPlay}
      aria-label={paused ? 'Resume' : 'Pause'}
      aria-pressed={paused}
      title={paused ? 'Resume (P)' : 'Pause (P)'}
      className={cn(
        'absolute top-2 right-2 z-20 w-11 h-11 rounded-full border flex items-center justify-center backdrop-blur-md transition-transform active:scale-95',
        className,
      )}
      style={{
        backgroundColor: `color-mix(in srgb, ${colors.panelBg} 82%, transparent)`,
        borderColor: colors.panelBorder,
        color: colors.textMain,
      }}
    >
      {paused ? <Play size={18} /> : <Pause size={18} />}
    </button>
  );
}

/** The card over a paused field. Sits under the corner button, over everything else. */
export function PausedOverlay({ onResume, colors }: { onResume: () => void; colors: PauseColors }) {
  return (
    <div
      className="absolute inset-0 z-10 flex items-center justify-center p-6 backdrop-blur-sm"
      style={{ backgroundColor: `color-mix(in srgb, ${colors.panelBg} 40%, transparent)` }}
      onPointerDown={notPlay}
      role="dialog"
      aria-label="Paused"
    >
      <div
        className={cn('rounded-[var(--shape-surface)] px-6 py-5 text-center', PANEL)}
        style={{ borderColor: colors.panelBorder, color: colors.textMain }}
      >
        <div className="text-2xl font-light">Paused</div>
        <div className="text-xs opacity-70 mt-1">Press P or tap Resume</div>
        <button
          type="button"
          onClick={onResume}
          onMouseDown={keepFocus}
          className="mt-4 min-h-11 px-6 py-3 rounded-[var(--shape-control)] font-medium text-sm inline-flex items-center gap-2 hover:scale-105 transition-transform"
          style={PRIMARY}
        >
          <Play size={16} /> Resume
        </button>
      </div>
    </div>
  );
}
