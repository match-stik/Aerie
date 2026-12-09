// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

/** The markdown every room that shows written words uses: letters, journal
 *  entries, memory blocks, old windows, compaction summaries. One rule they all
 *  share: a picture written into the words is never fetched. Text a companion
 *  was steered into writing could otherwise carry `![x](https://…?d=secret)`,
 *  and opening the entry would hand the address whatever it held, with no tap
 *  (the fourth kit sweep, Dec 9 2026). The alt text stays, in brackets, so the
 *  words still read. Chat has its own rule in MessageSegments, and the memory
 *  map drops pictures too. */
export const NO_FETCHED_PICTURES: Components = {
  img: ({ alt }) => (alt ? <span>[{alt}]</span> : null),
};

export function HouseMarkdown({ children, components }: { children: string; components?: Components }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={{ ...components, ...NO_FETCHED_PICTURES }}>
      {children}
    </ReactMarkdown>
  );
}
