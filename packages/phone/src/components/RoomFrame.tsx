// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// The frame every room opens in: its layer over the conversation, how it fades in and out, and the laptop's rule
// that a room comes in without the small zoom (.aerie-root[data-desk] .aerie-room in index.css). AppShell wears it,
// and so does every room that lays out its own body (Weather, Radar, Artifacts, the Studio, the GIF Lab, the
// Treehouse), so they all open the same way and sit on the same layer.
import React from 'react';
import { motion, useIsPresent } from 'motion/react';
import { cn } from '../lib/utils';

export function RoomFrame({ colors, className, embedded, children }: {
  colors: { textMain?: string };
  className?: string;
  /** Inside another room (the GIF Lab as a Studio tab): no frame of its own, only the children. */
  embedded?: boolean;
  children: React.ReactNode;
}) {
  // False for the whole of the exit animation, while this is still mounted.
  const present = useIsPresent();
  if (embedded) return <div className="contents">{children}</div>;
  return (
    // No opaque surface here: the wallpaper (App.tsx z-0) shows through room bodies by design.
    <motion.div
      className={cn('aerie-room absolute inset-0 z-40 flex flex-col', colors.textMain, className)}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.03, transition: { duration: 0.25 } }}
      // Still mounted at z-40 through the fade, over a Messages app at z-10 that is already painted and tappable.
      // Leaving means leaving.
      style={{ pointerEvents: present ? undefined : 'none' }}
    >
      {children}
    </motion.div>
  );
}
