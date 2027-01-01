import { Injectable, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { DuelStateService } from './duel-state.service';
import { DuelMatch } from './duel.model';

const RETRY_MS = 3000;
const MAX_FAILURES = 5;

@Injectable({ providedIn: 'root' })
export class DuelMatchmakingService {
  private duelStates = inject(DuelStateService);
  readonly match = signal<DuelMatch | null>(null);

  /** Emits once when paired. Unsubscribing leaves the queue. */
  search(): Observable<DuelMatch> {
    return new Observable<DuelMatch>((subscriber) => {
      let closed = false;
      let matched = false;
      let failures = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let pending: Promise<unknown> = Promise.resolve();
      const cancel = () =>
        this.duelStates
          .act({ action: 'cancel' })
          .catch((error) => console.warn('Unable to leave duel queue:', error));

      // Each call is also the heartbeat that keeps us in the queue.
      const attempt = async (fresh: boolean) => {
        try {
          const { match } = await this.duelStates.act({ action: 'search', fresh });
          failures = 0;
          if (match && !closed) {
            matched = true;
            subscriber.next(match);
            subscriber.complete();
          }
        } catch (error) {
          if (++failures >= MAX_FAILURES) subscriber.error(error);
          else console.warn('Duel pairing attempt failed, retrying:', error);
        }
        if (!closed) timer = setTimeout(() => (pending = attempt(fresh && failures > 0)), RETRY_MS);
      };

      pending = attempt(true);

      return () => {
        closed = true;
        clearTimeout(timer);
        // Wait for a search still under way, so it cannot put us back in the queue.
        if (!matched) void pending.then(cancel);
      };
    });
  }
}
