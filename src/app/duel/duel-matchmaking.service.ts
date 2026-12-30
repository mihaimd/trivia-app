import { Injectable, inject, signal } from '@angular/core';
import {
  Firestore,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { AppConstants } from '../shared/constants/app-constants';
import { DuelMatch, DuelPlayer, closestOpponent, newDuel } from './duel.model';

const RETRY_MS = 3000;
// A searching player who stopped sending heartbeats is considered gone.
const STALE_MS = 15000;
const MATCH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const CLEANUP_BATCH = 20;

interface QueueEntry extends DuelPlayer {
  status: 'waiting' | 'matched';
  lastSeen: Timestamp;
  matchId?: string;
  opponent?: DuelPlayer;
}

@Injectable({ providedIn: 'root' })
export class DuelMatchmakingService {
  private firestore = inject(Firestore);
  readonly match = signal<DuelMatch | null>(null);

  /** Emits once when paired. Unsubscribing leaves the queue. */
  search(player: DuelPlayer): Observable<DuelMatch> {
    return new Observable<DuelMatch>((subscriber) => {
      const ownRef = doc(this.firestore, AppConstants.FB_REF_DUEL_QUEUE, player.uid);
      let closed = false;
      let busy = false;
      let stopListening: (() => void) | undefined;
      let timer: ReturnType<typeof setInterval> | undefined;

      const attempt = async (heartbeat: boolean) => {
        if (busy || closed) return;
        busy = true;
        try {
          if (heartbeat) {
            await updateDoc(ownRef, { lastSeen: serverTimestamp() });
          }
          await this.tryPair(player);
        } catch (error) {
          if ((error as { code?: string }).code === 'permission-denied') {
            subscriber.error(error);
          } else {
            console.warn('Duel pairing attempt failed, retrying:', error);
          }
        } finally {
          busy = false;
        }
      };

      const start = async () => {
        await setDoc(ownRef, { ...player, status: 'waiting', lastSeen: serverTimestamp() });
        if (closed) return;
        // Not awaited: cleanup must never delay or break the search.
        this.deleteOldMatches(player.uid).catch((error) =>
          console.warn('Unable to delete old duel matches:', error),
        );
        stopListening = onSnapshot(
          ownRef,
          (snapshot) => {
            const entry = snapshot.data() as QueueEntry | undefined;
            if (entry?.status === 'matched' && entry.matchId && entry.opponent) {
              subscriber.next({ id: entry.matchId, self: player, opponent: entry.opponent });
              subscriber.complete();
            }
          },
          (error) => subscriber.error(error),
        );
        await attempt(false);
        if (!closed) {
          timer = setInterval(() => void attempt(true), RETRY_MS);
        }
      };

      start().catch((error) => subscriber.error(error));

      return () => {
        closed = true;
        clearInterval(timer);
        stopListening?.();
        deleteDoc(ownRef).catch((error) => console.warn('Unable to leave duel queue:', error));
      };
    });
  }

  private async deleteOldMatches(uid: string): Promise<void> {
    // The age is measured from server time, taken from the queue entry just written.
    const ownRef = doc(this.firestore, AppConstants.FB_REF_DUEL_QUEUE, uid);
    const own = (await getDocFromServer(ownRef)).data() as QueueEntry | undefined;
    if (!own) return;

    const cutoff = Timestamp.fromMillis(own.lastSeen.toMillis() - MATCH_RETENTION_MS);
    const matches = collection(this.firestore, AppConstants.FB_REF_DUEL_MATCHES);
    const expired = await getDocs(
      query(matches, where('createdAt', '<', cutoff), limit(CLEANUP_BATCH)),
    );
    await Promise.all(expired.docs.map((match) => deleteDoc(match.ref)));
  }

  private async tryPair(player: DuelPlayer): Promise<void> {
    const queue = collection(this.firestore, AppConstants.FB_REF_DUEL_QUEUE);
    const ownRef = doc(queue, player.uid);
    const own = (await getDocFromServer(ownRef)).data() as QueueEntry | undefined;
    if (own?.status !== 'waiting') return;

    // Both sides use server time, so wrong device clocks do not matter.
    const cutoff = Timestamp.fromMillis(own.lastSeen.toMillis() - STALE_MS);
    const snapshot = await getDocs(query(queue, where('lastSeen', '>=', cutoff)));
    const candidates = snapshot.docs
      .map((entry) => entry.data() as QueueEntry)
      .filter((entry) => entry.status === 'waiting');
    const found = closestOpponent(player, candidates);
    if (!found) return;

    const opponent: DuelPlayer = { uid: found.uid, name: found.name, score: found.score };
    const opponentRef = doc(queue, opponent.uid);
    const matchRef = doc(collection(this.firestore, AppConstants.FB_REF_DUEL_MATCHES));

    // The transaction stops two searchers from claiming the same player.
    await runTransaction(this.firestore, async (transaction) => {
      const mine = await transaction.get(ownRef);
      const theirs = await transaction.get(opponentRef);
      if (mine.data()?.['status'] !== 'waiting' || theirs.data()?.['status'] !== 'waiting') {
        return;
      }
      transaction.set(matchRef, {
        players: [player, opponent],
        state: newDuel(),
        createdAt: serverTimestamp(),
      });
      transaction.update(ownRef, { status: 'matched', matchId: matchRef.id, opponent });
      transaction.update(opponentRef, { status: 'matched', matchId: matchRef.id, opponent: player });
    });
  }
}
