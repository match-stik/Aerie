// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React, { useState, type ReactNode } from 'react';
import { Image as ImageIcon } from 'lucide-react';

/** A picture from a site the phone does not fetch from by itself (lib/picture-hosts):
 *  a small card naming the site, and the picture only once it is tapped. */
export function TapPicture({ host, children }: { host: string; children: () => ReactNode }) {
  const [shown, setShown] = useState(false);
  if (shown) return <>{children()}</>;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); setShown(true); }}
      className="my-1 inline-flex items-center gap-2 rounded-[var(--shape-control,0.75rem)] border border-current/20 bg-black/10 px-3 py-2 text-xs opacity-80 hover:opacity-100"
      title={`A picture from ${host}. Tap to load it.`}
    >
      <ImageIcon size={14} aria-hidden />
      <span>Picture from {host} · tap to show</span>
    </button>
  );
}
