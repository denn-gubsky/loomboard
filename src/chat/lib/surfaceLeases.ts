// Leases on workspace pages (loomcycle RFC HI, G38). While a lease is live a
// page does not close idle, the parked chat run that owns it does not end, and
// its frame path stays valid past its first ten minutes.
//
// One registry per window, keyed by exposure id: the chat card, the app panel
// and the pins can each hold the same page, and the server keeps ONE lease per
// page that a single DELETE ends for every client. So holds are counted here,
// and the lease is released only when the last one lets go (after a short
// grace, so a card that remounts or moves to the panel does not drop it).

/** The two calls a lease needs, as the client exposes them. */
export interface LeaseApi {
  leaseExposure(id: string, ttlS: number): Promise<{ lease_expires_at: string }>;
  releaseExposureLease(id: string): Promise<void>;
}

export type LeaseStatus =
  /** Asked for, no answer yet. */
  | "pending"
  /** Live until `until`. */
  | "held"
  /** The server keeps no leases (`max_lease_s: 0`, or a TTL over its bound):
   *  the page lives on its idle timeout alone. */
  | "refused"
  /** The page is closed, unknown or past its idle deadline (404). */
  | "gone"
  /** A transient failure; retried at the next renewal. */
  | "failed";

export interface LeaseState {
  status: LeaseStatus;
  /** When the lease ends (ms since the epoch), while held. */
  until?: number;
}

type Listener = (s: LeaseState) => void;

interface Entry {
  count: number;
  api: LeaseApi;
  state: LeaseState;
  listeners: Set<Listener>;
  renew?: ReturnType<typeof setTimeout>;
  grace?: ReturnType<typeof setTimeout>;
}

export interface LeaseOptions {
  /** The lease asked for. Ten minutes: under any sensible `max_lease_s`, and
   *  a closed tab's lease runs out soon after. */
  ttlS?: number;
  /** How often a held lease is renewed: well inside the TTL, so one failed
   *  renewal still leaves time for the next. */
  renewEveryMs?: number;
  /** How long a released page keeps its lease, in case it is held again. */
  graceMs?: number;
}

export class SurfaceLeases {
  private entries = new Map<string, Entry>();
  private readonly ttlS: number;
  private readonly renewEveryMs: number;
  private readonly graceMs: number;

  constructor(opts: LeaseOptions = {}) {
    this.ttlS = opts.ttlS ?? 600;
    this.renewEveryMs = opts.renewEveryMs ?? 180_000;
    this.graceMs = opts.graceMs ?? 2_000;
  }

  /** Hold page `id` leased until the returned function is called. `onState`
   *  hears the lease's state now and on every change. */
  hold(id: string, api: LeaseApi, onState?: Listener): () => void {
    let e = this.entries.get(id);
    if (!e) {
      e = { count: 0, api, state: { status: "pending" }, listeners: new Set() };
      this.entries.set(id, e);
      this.renew(id, e);
    } else if (e.grace) {
      clearTimeout(e.grace);
      e.grace = undefined;
    }
    e.count++;
    e.api = api;
    if (onState) {
      e.listeners.add(onState);
      onState(e.state);
    }
    const entry = e;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (onState) entry.listeners.delete(onState);
      entry.count--;
      if (entry.count > 0) return;
      entry.grace = setTimeout(() => this.drop(id, entry), this.graceMs);
    };
  }

  /** The lease state of page `id`, or undefined when nothing holds it. */
  stateOf(id: string): LeaseState | undefined {
    return this.entries.get(id)?.state;
  }

  private renew(id: string, e: Entry): void {
    e.api.leaseExposure(id, this.ttlS).then(
      (r) => {
        if (this.entries.get(id) !== e) return;
        const until = Date.parse(r.lease_expires_at);
        this.set(e, { status: "held", until: Number.isNaN(until) ? undefined : until });
        this.schedule(id, e);
      },
      (err: unknown) => {
        if (this.entries.get(id) !== e) return;
        const status = (err as { status?: number } | null)?.status;
        if (status === 404) {
          // Closed: no renewal can bring it back.
          this.set(e, { status: "gone" });
        } else if (status === 400 || status === 403) {
          this.set(e, { status: "refused" });
        } else {
          this.set(e, { status: "failed" });
          this.schedule(id, e);
        }
      },
    );
  }

  private schedule(id: string, e: Entry): void {
    e.renew = setTimeout(() => {
      e.renew = undefined;
      if (this.entries.get(id) === e) this.renew(id, e);
    }, this.renewEveryMs);
  }

  private set(e: Entry, s: LeaseState): void {
    e.state = s;
    for (const l of e.listeners) l(s);
  }

  private drop(id: string, e: Entry): void {
    if (this.entries.get(id) !== e) return;
    this.entries.delete(id);
    if (e.renew) clearTimeout(e.renew);
    // Only a lease that may be live needs ending; a gone or refused one has none.
    if (e.state.status === "held" || e.state.status === "pending" || e.state.status === "failed") {
      e.api.releaseExposureLease(id).catch(() => {
        // Lapses on its own at its TTL.
      });
    }
  }
}

/** The window's registry, shared by every surface of the app and the chat. */
export const surfaceLeases = new SurfaceLeases();

/** The lease calls of a client, or null when it predates them (client before
 *  1.174.0). */
export function leaseApiOf(client: unknown): LeaseApi | null {
  const c = client as Partial<LeaseApi> | null;
  return c && typeof c.leaseExposure === "function" && typeof c.releaseExposureLease === "function"
    ? (c as LeaseApi)
    : null;
}

/** Keep page `id` leased with `client` until the returned function is
 *  called; a no-op for a client that predates leases. */
export function holdSurfaceLease(client: unknown, id: string, onState?: (s: LeaseState) => void): () => void {
  const api = leaseApiOf(client);
  return api ? surfaceLeases.hold(id, api, onState) : () => {};
}
