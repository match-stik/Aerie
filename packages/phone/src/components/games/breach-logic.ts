// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Firewall Breach's rules, kept apart from the drawing so a world only paints
// and these can be tested.
//
// Levels are walls drawn as little pictures (a flame, a raven, a wren, a
// heart), then the plain wall the game always had; after that the round comes
// again a step tougher. Each level brings one shield along the bottom that
// catches one ball. Breaks without the ball touching the paddle in between
// build a combo, and the combo multiplies the points.

export const FIELD_W = 340;
export const FIELD_H = 510;
/** The physics step, at the 60Hz the game was tuned at. */
export const STEP_MS = 1000 / 60;

export const PADDLE_Y = 470;
export const PADDLE_H = 10;
export const PADDLE_W = 80;
export const PADDLE_MAX_W = 150;
/** The shield's line: under the paddle, over the bottom edge. */
export const SHIELD_Y = 496;
export const BALL_R = 4;
export const MAX_BALLS = 6;
/** The fastest a ball may go, overclocked or not, in field units per step. */
export const MAX_SPEED = 8;
/** Where the first row sits: low enough that the pause button never covers a block. */
export const WALL_TOP = 60;

export type PowerType = 'split' | 'width' | 'pierce' | 'overclock';
export const POWER_TYPES: PowerType[] = ['split', 'width', 'pierce', 'overclock'];
export const DROP_CHANCE = 0.2;

export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  /** Takes no damage and doesn't count toward clearing the level. */
  solid: boolean;
  row: number;
  col: number;
}

export interface Ball {
  x: number;
  y: number;
  dx: number;
  dy: number;
  r: number;
  pierce: boolean;
  overclock: boolean;
}

export interface Paddle { x: number; w: number }

// --- The levels -------------------------------------------------------------
// One string per row. '.' is empty, 1 to 4 is how many hits a block takes,
// '#' is a block that never breaks.

export type ShapeId = 'flame' | 'raven' | 'willow' | 'heart' | 'wall';

export const SHAPES: { id: ShapeId; name: string; rows: string[] }[] = [
  {
    id: 'flame',
    name: 'Flame',
    rows: [
      '.....2.....',
      '....32.....',
      '....331....',
      '...4321..2.',
      '..43211.32.',
      '.4321112321',
      '.432111123.',
      '..4321123..',
      '...43334...',
      '....#.#....',
    ],
  },
  {
    id: 'raven',
    name: 'Raven',
    rows: [
      '4.........4',
      '34...4...43',
      '234.444.432',
      '.234#4#432.',
      '..2344432..',
      '...23432...',
      '....343....',
      '...3.3.3...',
    ],
  },
  {
    id: 'willow',
    name: 'Willow',
    rows: [
      '........33.',
      '..444...3..',
      '.4#44..33..',
      '44432223...',
      '..3222223..',
      '..322222...',
      '...3333....',
      '....1.1....',
    ],
  },
  {
    id: 'heart',
    name: 'Heart',
    rows: [
      '..44...44..',
      '.4334.4334.',
      '43223432234',
      '43211211234',
      '.432111234.',
      '..4321234..',
      '...43234...',
      '....424....',
      '.....4.....',
    ],
  },
  {
    // The wall the game always had: four rows, toughest on top.
    id: 'wall',
    name: 'The wall',
    rows: ['444444', '333333', '222222', '111111'],
  },
];

/** Which picture a level is, and how many rounds of them came before it. */
export function levelPlan(level: number): { shape: (typeof SHAPES)[number]; round: number } {
  const n = Math.max(1, Math.floor(level)) - 1;
  return { shape: SHAPES[n % SHAPES.length], round: Math.floor(n / SHAPES.length) };
}

/** The blocks for a level, laid out across the field. Later rounds are a hit tougher, up to four. */
export function buildLevel(level: number): Block[] {
  const { shape, round } = levelPlan(level);
  const rows = shape.rows;
  const cols = rows[0].length;
  // The plain wall keeps its old roomy bricks; the pictures need a finer grid.
  const fine = cols > 8;
  const gap = fine ? 3 : 5;
  const margin = fine ? 8 : 5;
  const h = fine ? 14 : 15;
  const w = (FIELD_W - margin * 2 - gap * (cols - 1)) / cols;
  const blocks: Block[] = [];
  rows.forEach((line, r) => {
    for (let c = 0; c < cols; c++) {
      const ch = line[c];
      if (ch === '.' || ch === undefined) continue;
      const solid = ch === '#';
      const hp = solid ? 1 : Math.min(4, Number(ch) + round);
      blocks.push({
        x: margin + c * (w + gap),
        y: WALL_TOP + r * (h + gap),
        w,
        h,
        hp,
        maxHp: hp,
        solid,
        row: r,
        col: c,
      });
    }
  });
  return blocks;
}

/** A level is cleared when every block that can break has. */
export function levelCleared(blocks: readonly Block[]): boolean {
  return !blocks.some((b) => !b.solid);
}

/**
 * The ball's speed for a level. The old game served at 2.6 on each axis, about
 * 3.7 along its path; the first facelift served at 2.6 along the path on a
 * taller field, which read as crawling. So it
 * starts at 3.8 now and climbs to 7, under MAX_SPEED.
 */
export function ballSpeed(level: number): number {
  return Math.min(7, 3.8 + (Math.max(1, level) - 1) * 0.35);
}

export function levelBonus(level: number, shieldKept: boolean): number {
  return 100 + 25 * level + (shieldKept ? 150 : 0);
}

// --- Hitting things ---------------------------------------------------------

/** What a hit does to a block. Overclocked balls hit twice as hard; solid blocks shrug. */
export function hitBlock(block: Block, overclock: boolean): { broken: boolean } {
  if (block.solid) return { broken: false };
  block.hp -= overclock ? 2 : 1;
  return { broken: block.hp <= 0 };
}

/**
 * Which way a ball bounces off a block: off the side it overlaps least.
 * 'x' flips the ball sideways, 'y' up or down.
 */
export function bounceAxis(ball: Pick<Ball, 'x' | 'y' | 'r'>, block: Pick<Block, 'x' | 'y' | 'w' | 'h'>): 'x' | 'y' {
  const left = ball.x + ball.r - block.x;
  const right = block.x + block.w - (ball.x - ball.r);
  const top = ball.y + ball.r - block.y;
  const bottom = block.y + block.h - (ball.y - ball.r);
  return Math.min(left, right) < Math.min(top, bottom) ? 'x' : 'y';
}

export function touches(ball: Pick<Ball, 'x' | 'y' | 'r'>, box: { x: number; y: number; w: number; h: number }): boolean {
  return ball.x + ball.r > box.x && ball.x - ball.r < box.x + box.w && ball.y + ball.r > box.y && ball.y - ball.r < box.y + box.h;
}

/**
 * Off the paddle: where it lands sets the angle, up to 60 degrees either side
 * of straight up, and the speed stays what it was.
 */
export function paddleBounce(ballX: number, paddle: Paddle, speed: number): { dx: number; dy: number } {
  const half = paddle.w / 2;
  const hit = Math.max(-1, Math.min(1, (ballX - (paddle.x + half)) / half));
  const a = hit * (Math.PI / 3);
  return { dx: Math.sin(a) * speed, dy: -Math.cos(a) * speed };
}

/**
 * Never let a ball settle into skimming sideways between solid blocks: its
 * up-or-down share of the speed stays at least a third.
 */
export function keepMoving(dx: number, dy: number): { dx: number; dy: number } {
  const speed = Math.hypot(dx, dy);
  if (speed === 0) return { dx, dy };
  const minDy = speed * 0.35;
  if (Math.abs(dy) >= minDy) return { dx, dy };
  const ny = (dy < 0 ? -1 : 1) * minDy;
  const nx = (dx < 0 ? -1 : 1) * Math.sqrt(speed * speed - ny * ny);
  return { dx: nx, dy: ny };
}

/** Whether the shield catches a ball on its way down past the line. */
export function shieldCatches(shieldUp: boolean, ball: Pick<Ball, 'y' | 'r' | 'dy'>): boolean {
  return shieldUp && ball.dy > 0 && ball.y + ball.r >= SHIELD_Y;
}

// --- Combos -----------------------------------------------------------------

/** Points for breaking a block of `maxHp`, with the combo it made (this break included). */
export function breakPoints(maxHp: number, combo: number, overclock: boolean): number {
  return (overclock ? 20 : 10) * maxHp * comboMultiplier(combo);
}

/** ×1 to start, ×2 from the fourth break in a row, ×3 from the eighth, ×4 from the twelfth. */
export function comboMultiplier(combo: number): number {
  return 1 + Math.min(3, Math.floor(Math.max(0, combo) / 4));
}

/** A chain worth a shake and a flash: every fifth break in a row. */
export function bigChain(combo: number): boolean {
  return combo >= 5 && combo % 5 === 0;
}

// --- Power-ups --------------------------------------------------------------

/** One in five breaks drops something; solid blocks never break, so never drop. */
export function rollDrop(chance: number, pick: number): PowerType | null {
  if (chance >= DROP_CHANCE) return null;
  return POWER_TYPES[Math.min(POWER_TYPES.length - 1, Math.floor(pick * POWER_TYPES.length))];
}

/** Apply a caught power-up to the balls and the paddle. */
export function applyPower(type: PowerType, balls: Ball[], paddle: Paddle): void {
  switch (type) {
    case 'split': {
      const room = MAX_BALLS - balls.length;
      const twins = balls.slice(0, Math.max(0, room)).map((b) => ({ ...b, dx: -b.dx || 1 }));
      balls.push(...twins);
      break;
    }
    case 'width': {
      const centre = paddle.x + paddle.w / 2;
      paddle.w = Math.min(PADDLE_MAX_W, paddle.w + 30);
      paddle.x = clampPaddle(centre - paddle.w / 2, paddle.w);
      break;
    }
    case 'pierce':
      for (const b of balls) b.pierce = true;
      break;
    case 'overclock':
      for (const b of balls) {
        b.overclock = true;
        const speed = Math.hypot(b.dx, b.dy) || 1;
        const next = Math.min(MAX_SPEED, speed * 1.3);
        b.dx = (b.dx / speed) * next;
        b.dy = (b.dy / speed) * next;
      }
      break;
  }
}

export function clampPaddle(x: number, w: number): number {
  return Math.max(0, Math.min(x, FIELD_W - w));
}
