/** Emplacement d'une réserve, lié à un objet du monde par son id (-1 : libre). */
export interface Slot {
  id: number;
}

/** Emplacement déjà lié à `id`, sinon un emplacement libre à initialiser, sinon rien. */
export function claim<T extends Slot>(slots: T[], id: number): T | undefined {
  let free: T | undefined;
  for (const s of slots) {
    if (s.id === id) return s;
    if (s.id === -1) free ??= s;
  }
  return free;
}

export function has(objects: readonly { id: number }[], id: number): boolean {
  for (const o of objects) if (o.id === id) return true;
  return false;
}
