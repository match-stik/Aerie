// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import { useRef, useState, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Gamepad2, BrainCircuit, Zap, Grid3X3, KeyRound, CircleDot, ActivitySquare, ArrowDownToLine, ShieldAlert, Layers, Anchor, Spade, Settings, type LucideIcon } from 'lucide-react';
import { AppShell } from './AppShell';
import { ThemeConfig, contrastTextColor } from '../lib/theme';
import { cn } from '../lib/utils';
import { useBackHandler } from '../lib/use-back-handler';
import { SystemSweeper } from './games/SystemSweeper';
import { PasscodeGame } from './games/PasscodeGame';
import { PingGame } from './games/PingGame';
import { PulseGlideGame } from './games/PulseGlideGame';
import { SignalLandingGame } from './games/SignalLandingGame';
import { CoreDefenseGame } from './games/CoreDefenseGame';
import { FirewallBreachGame } from './games/FirewallBreachGame';
import { BattleshipGame } from './games/BattleshipGame';
import { BingoGame } from './games/Bingo';
import { CardRoom } from './games/CardRoom';
import { BingoSetup } from './games/BingoSetup';
import { MemoryMatch } from './games/MemoryMatch';
import { ReactionTest } from './games/ReactionTest';
import { ACCENT_INK, PANEL } from './games/game-look';
import { readNumber, readText } from './games/arcade-kit';
import { parseStats, STATS_KEY } from './games/passcode-logic';
import { DEFAULT_DRAWER_LOOK, drawerTileStyle, type DrawerLook } from '../lib/drawer-look';

interface GamesAppProps {
  onClose: () => void;
  /** Them app drawer tile choices, so a game's icon wears the same tile (lib/drawer-look.ts). */
  tileLook?: DrawerLook;
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
}

// --- THE MENU ---
// Every game wears the same card: the house
// panel, a small heading, the title in the fitted accent ink, a tinted icon
// box, a line about the game and, where one is kept, the best so far.
type GameId = 'battleship' | 'cards' | 'bingo' | 'memory' | 'reaction' | 'sweeper' | 'passcode' | 'ping' | 'glide' | 'landing' | 'core' | 'breach';

interface MenuGame {
  id: GameId;
  title: string;
  eyebrow: string;
  blurb: string;
  icon: LucideIcon;
  best?: () => string | null;
}

// The rooms we play together first, then the rest A to Z by name (theirs, Nov
// 29 2026). Names and lines are plain enough for anybody's house, since the
// kit carries them too; the ids and saved bests are unchanged.
const MENU: MenuGame[] = [
  { id: 'bingo', title: 'Bingo Night', eyebrow: 'Together', icon: Grid3X3, blurb: 'Cards for everyone, numbers called out loud, and a free square in the middle.' },
  { id: 'cards', title: 'The Card Room', eyebrow: 'Together', icon: Spade, blurb: 'One deck, four seats, and a table of card games to deal.' },
  { id: 'battleship', title: 'The Fleet Room', eyebrow: 'Together', icon: Anchor, blurb: 'Sealed boards, saved battles, and plenty of trash talk.' },
  { id: 'breach', title: 'Firewall Breach', eyebrow: 'Arcade', icon: Layers, blurb: "Break the wall a block at a time: a server's firewall, or a cathedral's glass." },
  { id: 'glide', title: 'Glide', eyebrow: 'Arcade', icon: ActivitySquare, blurb: 'Tap to lift and thread the gaps, over the rooftops or through the deep.' },
  { id: 'core', title: 'Hold the Center', eyebrow: 'Arcade', icon: ShieldAlert, blurb: 'Things come for the middle. Keep the fire lit, or the core online.', best: () => { const b = readNumber('core_defense_best'); return b ? `Best ${b}` : null; } },
  { id: 'memory', title: 'Pairs', eyebrow: 'Puzzle', icon: BrainCircuit, blurb: 'Turn two cards over and remember where they were. Three decks.' },
  { id: 'passcode', title: 'Passcode', eyebrow: 'Words', icon: KeyRound, blurb: 'Guess the five-letter word in six tries. A new one every day, or free play.', best: () => { const s = parseStats(readText(STATS_KEY)); return s.bestStreak ? `Streak ${s.bestStreak}` : null; } },
  { id: 'reaction', title: 'Quick Draw', eyebrow: 'Reflex', icon: Zap, blurb: 'Wait for it, then tap. Five rounds, or a tricky mode with decoys.', best: () => { const b = readNumber('radar_reaction_best'); return b ? `${b} ms` : null; } },
  { id: 'ping', title: 'Rally', eyebrow: 'Arcade', icon: CircleDot, blurb: 'Keep the ball in play and aim for the lit tiles. Four courts.' },
  { id: 'sweeper', title: 'Sweeper', eyebrow: 'Puzzle', icon: Grid3X3, blurb: 'Open every safe square and flag the mines. Three board sizes.' },
  { id: 'landing', title: 'Touchdown', eyebrow: 'Arcade', icon: ArrowDownToLine, blurb: 'Bring the lander down gently on the pad. Four places to land.' },
];

function GameCard({ game, index, border, onOpen, tileLook }: { game: MenuGame; index: number; border: string; onOpen: () => void; tileLook: DrawerLook }): ReactNode {
  const Icon = game.icon;
  // Only the drawer's paint (icon colour, fill or none), not its size or shape.
  const { color, background, borderColor, boxShadow } = drawerTileStyle(tileLook);
  const tilePaint = { color, background, borderColor, boxShadow };
  const best = game.best?.() ?? null;
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * 0.025 }}
      className={cn('relative rounded-[var(--shape-surface)] px-5 py-3.5 text-left transition-transform hover:scale-[1.02] active:scale-95', PANEL, border)}
    >
      <div className="flex items-center gap-4">
        {/* The same tile as the app drawer, fill and icon colour both, so a
            game's icon matches its icon everywhere else in the house (theirs,
            Nov 29 2026: the game screen's icons were lighter than the rest). */}
        <div className="aerie-app-tile flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--shape-control)]" style={tilePaint}>
          <Icon size={24} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="text-[9px] font-semibold uppercase tracking-[.24em] opacity-60">{game.eyebrow}</div>
            {best && (
              <div className="ml-auto text-[10px] tabular-nums rounded-full px-2 py-0.5 border" style={{ borderColor: `color-mix(in srgb, ${ACCENT_INK} 30%, transparent)`, color: ACCENT_INK }}>
                {best}
              </div>
            )}
          </div>
          <h3 className="mt-0.5 font-serif text-lg" style={{ color: ACCENT_INK }}>{game.title}</h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--aerie-text)' }}>{game.blurb}</p>
        </div>
      </div>
    </motion.button>
  );
}

// --- MAIN APP COMPONENT ---
export function GamesApp({ onClose, themeConfig, themeMode, tileLook = DEFAULT_DRAWER_LOOK }: GamesAppProps) {
  // Every card in the games is solid: the theme's panel is a little
  // see-through on purpose elsewhere, so the games take the solid one. It
  // keeps the house panel's class too: the solid fill, the faint accent wash and the
  // palette's shadow all come from .aerie-theme-panel, which the bare
  // background used to drop.
  const colors = { ...themeConfig[themeMode], panelBg: 'bg-[var(--aerie-panel-solid)] aerie-theme-panel' };
  const [activeGame, setActiveGame] = useState<'menu' | GameId>('menu');
  // Bingo's setup page, behind the gear in its header.
  const [bingoSetup, setBingoSetup] = useState(false);

  const extractColor = (twClass: string) => {
    if (twClass.startsWith('#')) return twClass;
    
    // A custom theme and every palette name their colors as CSS variables,
    // bare (var(--pal-primary)) or inside a Tailwind class
    // (bg-[var(--pal-surface)]). Read the live value: the games mix and pastel
    // these, and a palette class that fell through to the white fallback below
    // is what turned every game white when the palettes came in.
    const varMatch = twClass.match(/var\((--[A-Za-z0-9-]+)\)/);
    if (varMatch) {
      const val = getComputedStyle(document.documentElement).getPropertyValue(varMatch[1]).trim();
      if (val) return val;
      return `var(${varMatch[1]})`;
    }
    
    const match = twClass.match(/\[(#[0-9A-Fa-f]{6})\]/);
    if (match) return match[1];
    
    // Fallbacks for standard tailwind colors used in monochrome
    if (twClass.includes('white')) return '#ffffff';
    if (twClass.includes('black')) return '#000000';
    if (twClass.includes('gray-100')) return '#f3f4f6';
    if (twClass.includes('gray-400')) return '#9ca3af';
    if (twClass.includes('gray-500')) return '#6b7280';
    if (twClass.includes('gray-900')) return '#111827';
    
    return '#ffffff'; // default fallback
  };

  const toPastel = (hex: string) => {
    if (!hex.startsWith('#')) return hex;
    const r = parseInt(hex.substring(1, 3), 16) || 0;
    const g = parseInt(hex.substring(3, 5), 16) || 0;
    const b = parseInt(hex.substring(5, 7), 16) || 0;
    
    const rNorm = r / 255;
    const gNorm = g / 255;
    const bNorm = b / 255;
    const max = Math.max(rNorm, gNorm, bNorm);
    const min = Math.min(rNorm, gNorm, bNorm);
    let h = 0, s = 0, l = (max + min) / 2;
    
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rNorm: h = (gNorm - bNorm) / d + (gNorm < bNorm ? 6 : 0); break;
        case gNorm: h = (bNorm - rNorm) / d + 2; break;
        case bNorm: h = (rNorm - gNorm) / d + 4; break;
      }
      h /= 6;
    }
    
    // Keep the accent legible without repainting it. The old floors (0.75 dark,
    // 0.65 light) lightened every accent past its own identity — an orange came
    // out peach across the whole arcade. Floor only what would actually be
    // unreadable against the surface, and leave anything already legible alone.
    if (themeMode === 'dark') {
      if (s > 0.1) {
        s = Math.max(s, 0.85); // high saturation
      }
      l = Math.max(l, 0.5); // only lift accents too dark to read on black
    } else {
      if (s > 0.1) {
        s = Math.min(s, 0.8);
      }
      l = Math.min(Math.max(l, 0.35), 0.6); // keep it off white, not washed toward it
    }
    
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };
    
    let rNew, gNew, bNew;
    if (s === 0) {
      rNew = gNew = bNew = l;
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      rNew = hue2rgb(p, q, h + 1/3);
      gNew = hue2rgb(p, q, h);
      bNew = hue2rgb(p, q, h - 1/3);
    }
    
    const toHex = (x: number) => {
      const hexStr = Math.round(x * 255).toString(16);
      return hexStr.length === 1 ? '0' + hexStr : hexStr;
    };
    
    return `#${toHex(rNew)}${toHex(gNew)}${toHex(bNew)}`;
  };

  const fleetAccent = extractColor(colors.accent);
  // One accent for every game card, halfway between the theme's own color and
  // the old pastel: on a dark palette the pastel was harsh on the eyes and the
  // raw color dim. The Fleet Room and Card Room keep their own colors
  // inside; only their cards on this menu take the shared one.
  const mixHex = (a: string, b: string, t: number) => {
    const pa = /^#([0-9a-f]{6})$/i.exec(a.trim()), pb = /^#([0-9a-f]{6})$/i.exec(b.trim());
    if (!pa || !pb) return b;
    const ca = [0, 2, 4].map((i) => parseInt(pa[1].slice(i, i + 2), 16));
    const cb = [0, 2, 4].map((i) => parseInt(pb[1].slice(i, i + 2), 16));
    return '#' + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };
  // The same readable accent the rest of the house writes words in (the fitted
  // --aerie-accent-ink), so the Games list wears their theme like every other
  // room. The old halfway-to-pastel pushed a soft accent to full saturation:
  // them sage Everforest came out a loud green beside a sage drawer (theirs,
  // Nov 28 2026). The old mix stays as the fallback for a house with no ink.
  const houseInk = (() => {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue('--aerie-accent-ink').trim();
      return /^#[0-9a-f]{6}$/i.test(v) ? v : null;
    } catch { return null; }
  })();
  const gameAccent = houseInk ?? mixHex(fleetAccent, toPastel(fleetAccent), 0.5);
  const rawColors = {
    pageBg: extractColor(colors.pageBg),
    panelBg: 'var(--aerie-panel-solid)',
    panelBorder: extractColor(colors.panelBorder),
    textMain: extractColor(colors.textMain),
    textMuted: extractColor(colors.textMuted),
    userBubbleBg: extractColor(colors.userBubbleBg),
    userBubbleText: extractColor(colors.userBubbleText),
    compBubbleBg: extractColor(colors.compBubbleBg),
    compBubbleText: extractColor(colors.compBubbleText),
    accent: gameAccent,
    accentText: contrastTextColor(gameAccent),
  };
  const fleetColors = {
    ...rawColors,
    accent: fleetAccent,
    accentText: 'var(--aerie-on-accent)',
  };

  const getGameTitle = () => {
    switch (activeGame) {
      case 'battleship': return 'The Fleet Room';
      case 'cards': return 'The Card Room';
      case 'bingo': return bingoSetup ? 'Bingo Setup' : 'Bingo Night';
      case 'memory': return 'Pairs';
      case 'reaction': return 'Quick Draw';
      case 'sweeper': return 'Sweeper';
      case 'passcode': return 'Passcode';
      case 'ping': return 'Rally';
      case 'glide': return 'Glide';
      case 'landing': return 'Touchdown';
      case 'core': return 'Hold the Center';
      case 'breach': return 'Firewall Breach';
      default: return 'Games';
    }
  };

  // Back button goes "one level out": from a game back to the menu, from
  // the menu out of the app — same behaviour as the hand-rolled header
  // had, just plumbed into AppShell's onClose.
  // Coming back from a game landed the user wherever the last scroll left this
  // container — bottom of a chat meant bottom of the games list. The menu is a
  // place you arrive at, so it starts at the top.
  // The game a moment ago could scroll the app's own body as well as its own
  // box, and with the exit animation the menu mounts after this effect would
  // have run, so the menu resets both the moment it mounts.
  const menuScrollRef = useRef<HTMLDivElement | null>(null);
  const setMenuScroll = (el: HTMLDivElement | null) => {
    menuScrollRef.current = el;
    if (!el) return;
    el.scrollTop = 0;
    const body = el.closest('.aerie-app-body');
    if (body) body.scrollTop = 0;
  };

  const handleBack = () => {
    if (activeGame === 'bingo' && bingoSetup) { setBingoSetup(false); return; }
    if (activeGame === 'menu') onClose(); else setActiveGame('menu');
  };
  // The phone's back gesture goes to this menu from inside a game, the same
  // place the header's arrow goes.
  useBackHandler(activeGame !== 'menu', () => {
    if (activeGame === 'bingo' && bingoSetup) setBingoSetup(false);
    else setActiveGame('menu');
  });

  return (
    <AppShell
      title={getGameTitle()}
      icon={Gamepad2}
      onClose={handleBack}
      themeConfig={themeConfig}
      themeMode={themeMode}
      // Bingo scrolls inside itself so its cage can stay pinned to the top.
      // A flex body gives its h-full a real height.
      bodyClassName={activeGame === 'bingo' ? 'flex flex-col' : activeGame === 'battleship' ? 'aerie-wide-room' : undefined}
      headerRight={activeGame === 'bingo' ? (
        <button
          onClick={() => setBingoSetup((v) => !v)}
          className={cn('rounded-full p-2 transition-colors hover:bg-black/10 dark:hover:bg-white/10', colors.textMuted)}
          title={bingoSetup ? 'Back to the table' : 'Bingo setup'}
          aria-label={bingoSetup ? 'Back to the table' : 'Bingo setup'}
          style={bingoSetup ? { color: colors.accent } : undefined}
        >
          <Settings size={16} />
        </button>
      ) : undefined}
    >
      {/* Content */}
      {/* The whole room, to the bottom of the screen: the body's padding is
          cancelled by the negative margins, so the height has to add it back,
          or the game ends short and a tap below it lands on nothing (theirs,
          Nov 29 2026: tapping under Glide's field did nothing). Only the
          arcade games; the rooms keep the layout they were built in. */}
      <div className={cn('relative -mx-4 -my-4', ['glide', 'landing', 'ping', 'core', 'breach'].includes(activeGame)
        ? 'overflow-x-hidden overflow-y-auto scrollbar-hide h-[calc(100%+2rem)]'
        : 'flex-1 overflow-hidden')}>
        <AnimatePresence mode="wait">
          {activeGame === 'menu' && (
            <motion.div
              key="menu"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              // The list goes two across once the room is wide enough for it,
              // measured on the room itself, not the window.
              className="@container h-full p-4 flex flex-col gap-4"
            >
              <div ref={setMenuScroll} className="grid grid-cols-1 @xl:grid-cols-2 gap-3 overflow-y-auto -mx-2 px-2 pt-1 pb-20 scrollbar-hide">
                {MENU.map((g, i) => (
                  <GameCard key={g.id} game={g} index={i} border={colors.panelBorder} onOpen={() => { setBingoSetup(false); setActiveGame(g.id); }} tileLook={tileLook} />
                ))}
              </div>
            </motion.div>
          )}

          {activeGame === 'battleship' && (
            <motion.div
              key="battleship"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <BattleshipGame colors={colors} rawColors={fleetColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'cards' && (
            <motion.div
              key="cards"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <CardRoom colors={colors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'bingo' && (
            <motion.div
              key="bingo"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              {bingoSetup ? (
                <div className="h-full overflow-y-auto scrollbar-hide p-4">
                  <BingoSetup colors={colors} />
                </div>
              ) : (
                <BingoGame colors={colors} />
              )}
            </motion.div>
          )}

          {activeGame === 'memory' && (
            <motion.div 
              key="memory"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <MemoryMatch rawColors={rawColors} />
            </motion.div>
          )}

          {activeGame === 'reaction' && (
            <motion.div 
              key="reaction"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <ReactionTest rawColors={rawColors} />
            </motion.div>
          )}

          {activeGame === 'sweeper' && (
            <motion.div 
              key="sweeper"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <SystemSweeper colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'passcode' && (
            <motion.div 
              key="passcode"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <PasscodeGame colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'ping' && (
            <motion.div 
              key="ping"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <PingGame colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'glide' && (
            <motion.div 
              key="glide"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <PulseGlideGame colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'landing' && (
            <motion.div 
              key="landing"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <SignalLandingGame colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'core' && (
            <motion.div 
              key="core"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <CoreDefenseGame colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}

          {activeGame === 'breach' && (
            <motion.div 
              key="breach"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="h-full"
            >
              <FirewallBreachGame colors={colors} rawColors={rawColors} onExit={() => setActiveGame('menu')} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AppShell>
  );
}
