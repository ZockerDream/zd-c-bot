export interface QueueTrack {
  encoded: string;
  title: string;
  author: string;
  uri: string | null;
  lengthMs: number;
  isStream: boolean;
  artworkUrl: string | null;
  requestedBy: string;
}

export type LoopMode = "off" | "track" | "queue";
export const MAX_QUEUE = 500;

/** Warteschlange eines Servers. Reine Logik ohne Discord und Lavalink, damit sie sich testen lässt. */
export class TrackQueue {
  current: QueueTrack | null = null;
  upcoming: QueueTrack[] = [];
  loop: LoopMode = "off";
  /** Bereits gespielte Titel, nur für loop=queue. */
  private played: QueueTrack[] = [];

  /** Fügt Titel hinzu. Gibt die Anzahl der wirklich aufgenommenen zurück (Obergrenze MAX_QUEUE). */
  add(tracks: QueueTrack[]): number {
    const room = Math.max(0, MAX_QUEUE - this.upcoming.length);
    const take = tracks.slice(0, room);
    this.upcoming.push(...take);
    return take.length;
  }

  /** Nächster Titel nach Ende oder Überspringen. `skipped` ignoriert loop=track. */
  advance(skipped = false): QueueTrack | null {
    const prev = this.current;
    if (prev && this.loop === "track" && !skipped) return prev;
    if (prev && this.loop === "queue") this.played.push(prev);
    let next = this.upcoming.shift() ?? null;
    if (!next && this.loop === "queue" && this.played.length > 0) {
      this.upcoming = this.played;
      this.played = [];
      next = this.upcoming.shift() ?? null;
    }
    this.current = next;
    return next;
  }

  /** Entfernt den Titel an Position (1 = erster in der Warteschlange). */
  remove(position: number): QueueTrack | null {
    if (position < 1 || position > this.upcoming.length) return null;
    return this.upcoming.splice(position - 1, 1)[0] ?? null;
  }

  shuffle(rand: (n: number) => number = (n) => Math.floor(Math.random() * n)): void {
    for (let i = this.upcoming.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [this.upcoming[i], this.upcoming[j]] = [this.upcoming[j]!, this.upcoming[i]!];
    }
  }

  clear(): void {
    this.current = null;
    this.upcoming = [];
    this.played = [];
  }

  get totalLengthMs(): number {
    return this.upcoming.reduce((s, t) => s + (t.isStream ? 0 : t.lengthMs), 0);
  }
}

export function formatLength(ms: number, isStream = false): string {
  if (isStream) return "LIVE";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Was passiert bei einem Titelende von Lavalink? „replaced“ und „stopped“ löst der Bot selbst aus.
 * Bei „loadFailed“ wird mit skipped=true weitergemacht, damit loop=track einen kaputten Titel nicht endlos wiederholt.
 * Der „exception“-Event rückt nie vor, weil darauf immer ein „end“ folgt (sonst würde ein Titel doppelt übersprungen).
 */
export function endDecision(reason: string): { advance: boolean; skipped: boolean } {
  if (reason === "finished") return { advance: true, skipped: false };
  if (reason === "loadFailed") return { advance: true, skipped: true };
  return { advance: false, skipped: false };
}
