/**
 * Triply AI proposals waiting for the user's confirmation. A proposal is created when the AI
 * answers, shown as a preview, and saved only when the user applies it, from this server-side
 * copy: the client sends the proposal id, never the content, so what is saved is exactly what was
 * validated and shown.
 *
 * Applying is idempotent: a repeated or concurrent apply of the same proposal (double click,
 * network retry) runs once and every caller gets the same result, so a retried "save the
 * generated trip" never creates a second trip.
 *
 * In-memory, like the rate limiter: one API process. A restart drops pending proposals (410
 * PROPOSAL_EXPIRED; the user asks again). Nothing here needs to outlive a session, which is why
 * no database table is used.
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '../../utils/AppError.js';

export const PROPOSAL_TTL_MS = 30 * 60 * 1000;
export const MAX_PROPOSALS = 2_000;

interface Entry<T, R> {
  userId: string;
  payload: T;
  expiresAt: number;
  state: 'pending' | 'applying' | 'applied';
  running?: Promise<R>;
  result?: R;
}

const expired = () =>
  new AppError('This suggestion has expired. Ask Triply AI again.', 410, 'PROPOSAL_EXPIRED');

export class ProposalStore<T, R> {
  private readonly entries = new Map<string, Entry<T, R>>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Stores a proposal for this user; returns its id and expiry (ISO). */
  put(userId: string, payload: T): { proposalId: string; expiresAt: string } {
    this.sweep();
    while (this.entries.size >= MAX_PROPOSALS) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    const proposalId = randomUUID();
    const expiresAt = this.now() + PROPOSAL_TTL_MS;
    this.entries.set(proposalId, { userId, payload, expiresAt, state: 'pending' });
    return { proposalId, expiresAt: new Date(expiresAt).toISOString() };
  }

  /**
   * Runs `apply` once for this proposal. Another user's proposal answers like an expired one, so
   * ids reveal nothing. A failed apply leaves the proposal pending (it can be retried while valid);
   * a successful one is remembered until the proposal expires and answered again on repeats.
   */
  async apply(proposalId: string, userId: string, apply: (payload: T) => Promise<R>): Promise<R> {
    this.sweep();
    const entry = this.entries.get(proposalId);
    if (entry === undefined || entry.userId !== userId) throw expired();
    if (entry.state === 'applied') return entry.result as R;
    if (entry.state === 'applying') return entry.running as Promise<R>;
    entry.state = 'applying';
    // Through a promise, so a synchronous throw also resets the state below.
    entry.running = Promise.resolve().then(() => apply(entry.payload));
    try {
      entry.result = await entry.running;
      entry.state = 'applied';
      return entry.result;
    } catch (error) {
      entry.state = 'pending';
      delete entry.running;
      throw error;
    }
  }

  /** True while this user's proposal can still be applied (not expired, not applied yet). */
  isPending(proposalId: string, userId: string): boolean {
    this.sweep();
    const entry = this.entries.get(proposalId);
    return entry !== undefined && entry.userId === userId && entry.state === 'pending';
  }

  /**
   * Drops a proposal (for one that can never be applied, such as a stale edit). With a userId,
   * only that user's proposal is dropped, so a client cannot discard someone else's.
   */
  discard(proposalId: string, userId?: string): void {
    const entry = this.entries.get(proposalId);
    if (entry === undefined || entry.state === 'applying') return;
    if (userId !== undefined && entry.userId !== userId) return;
    this.entries.delete(proposalId);
  }

  clear(): void {
    this.entries.clear();
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now && entry.state !== 'applying') this.entries.delete(id);
    }
  }
}
