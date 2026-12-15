// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The quiet line a room shows while it loads, when it is empty, or when something didn't come back: one small card,
// centered, muted. Rooms used to write their own with drifting sizes, and these are the lines that kept ending up
// floating bare on the wallpaper (the build notes' first rule); every room draws them from here now.
import React from 'react';
import { surface } from './surface';

export function RoomNote({ colors, className, children }: {
  colors: { panelBg?: string; panelBorder?: string; textMuted?: string };
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={surface(colors, 'px-3 py-6 text-center text-xs backdrop-blur-md', colors.textMuted, className)}>{children}</div>;
}
