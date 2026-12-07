/**
 * Recognitions under way in the background, by tag id (technical-design-pen-up-record.md §5): the
 * review waits for one of these instead of recognising the same text again.
 */
const inFlight = new Map<string, Promise<unknown>>();

/** Registers `done` for `id`; returns the call that removes it again. */
export function markRecognitionInFlight(id: string, done: Promise<unknown>): () => void {
  inFlight.set(id, done);
  return () => {
    if (inFlight.get(id) === done) {
      inFlight.delete(id);
    }
  };
}

export function recognitionInFlight(id: string): Promise<unknown> | null {
  return inFlight.get(id) ?? null;
}
