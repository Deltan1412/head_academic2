// In-flight work counter, reported by /api/health. Background generation is in-memory
// and non-durable, so the desktop shell checks this before quitting and warns when
// closing would lose work. Covers agent turns and Gamma pushes (which poll up to 180 s).
let count = 0;

export async function trackInFlight<T>(work: () => Promise<T>): Promise<T> {
  count += 1;
  try {
    return await work();
  } finally {
    count -= 1;
  }
}

export function inFlightCount(): number {
  return count;
}
