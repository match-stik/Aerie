// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Tapping a face beside a bubble opens that companion's own contact card, not only the small faces at the top.
// The bubble says whose face it was; the app opens the card on them.
export const OPEN_CONTACT_EVENT = 'aerie:open-contact';

export function openContactCard(slug: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_CONTACT_EVENT, { detail: slug }));
}
