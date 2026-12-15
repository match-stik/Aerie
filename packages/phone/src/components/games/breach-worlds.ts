// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The worlds Firewall Breach can be played in. Each one paints the backdrop,
// the blocks, the paddle, the ball and the shield, and has its own words; the
// rules in breach-logic.ts are the same everywhere. The pick is saved, and
// each world keeps its own best.
//
// The Server is the game as it always was. The Cathedral is stained glass:
// every block is a pane that shatters into coloured light (a cathedral for
// the cathedral builder).
import type { Paint } from './arcade-kit';
import type { Ball, Block, PowerType } from './breach-logic';
import type { ToneLook } from './breach-tones';
import { serverWorld } from './breach-server';
import { cathedralWorld } from './breach-cathedral';

/** How the run is going, for a world that answers to it. */
export interface BreachRun {
  level: number;
  /** Breaks in a row without the paddle. */
  combo: number;
  playing: boolean;
  shieldUp: boolean;
}

export interface BreachWorld {
  /** Move the scenery on one physics step. */
  step(run: BreachRun): void;
  /** The backdrop colour behind the wall, for fitting the block colours to it. */
  behind(p: Paint): string;
  /** How vivid the blocks are here. */
  look: ToneLook;
  drawBackdrop(ctx: CanvasRenderingContext2D, p: Paint, run: BreachRun): void;
  /** `tone` is the colour for its hits left (or the solid colour); `flash` runs 1 to 0 after a hit. */
  drawBlock(ctx: CanvasRenderingContext2D, b: Block, tone: string, flash: number, p: Paint): void;
  drawPaddle(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, squash: number, p: Paint): void;
  drawBall(ctx: CanvasRenderingContext2D, ball: Ball, trail: readonly { x: number; y: number }[], p: Paint): void;
  /** `color` is the one powerColor gave for it. */
  drawPowerUp(ctx: CanvasRenderingContext2D, x: number, y: number, type: PowerType, color: string, p: Paint): void;
  /** The one save along the bottom, while it's up. */
  drawShield(ctx: CanvasRenderingContext2D, p: Paint): void;
  powerColor(type: PowerType, tones: readonly string[], p: Paint): string;
  /** How a block goes: square bits of data, or shards of glass that fall. */
  breaks: 'bits' | 'shards';
}

export type WorldId = 'server' | 'cathedral';

export interface BreachPlace {
  id: WorldId;
  /** On the picker chip. */
  name: string;
  blurb: string;
  howTo: string;
  /** Where its best score is kept. */
  bestKey: string;
  make(): BreachWorld;
  /** What a caught power-up is called here. */
  power: Record<PowerType, string>;
  /** The floater as a level starts, from the picture's name. */
  levelName(shape: string, level: number): string;
  cleared: string;
  shieldDown: string;
  shieldKept: string;
  /** The line under the score when a run ends. */
  lost(level: number): string;
}

export const WORLDS: BreachPlace[] = [
  {
    id: 'server',
    name: 'The Server',
    blurb: 'Break through the firewall, block by block',
    howTo: 'Slide to move the paddle and break the wall. The shield catches one ball a level. Breaks without the paddle build a combo.',
    // The key the game always used, so nobody loses a score.
    bestKey: 'firewall_breach_best',
    make: () => serverWorld(),
    power: { split: 'Packet split', width: 'Bandwidth boost', pierce: 'Direct injection', overclock: 'Overclocked' },
    levelName: (shape, level) => `Level ${level} · ${shape}`,
    cleared: 'Firewall cleared',
    shieldDown: 'Shield down',
    shieldKept: 'Shield held',
    lost: (level) => `Disconnected on level ${level}`,
  },
  {
    id: 'cathedral',
    name: 'The Cathedral',
    blurb: 'Stained glass that shatters into coloured light',
    howTo: 'Slide to move the rail and break the glass. The candles catch one light a window. Breaks without the rail build a combo.',
    bestKey: 'firewall_breach_best_cathedral',
    make: () => cathedralWorld(),
    power: { split: 'Twin lights', width: 'Wider rail', pierce: 'Through the glass', overclock: 'Noon sun' },
    levelName: (shape, level) => (shape === 'The wall' ? `Window ${level} · The rose` : `Window ${level} · ${shape}`),
    cleared: 'Light let in',
    shieldDown: 'Candles out',
    shieldKept: 'Candles kept',
    lost: (level) => `The light went out at window ${level}`,
  },
];

export const WORLD_KEY = 'firewall_breach_world';

/** A saved pick, or the Server if there isn't one or it isn't a world any more. */
export function worldFor(saved: string | null | undefined): BreachPlace {
  return WORLDS.find((w) => w.id === saved) ?? WORLDS[0];
}
