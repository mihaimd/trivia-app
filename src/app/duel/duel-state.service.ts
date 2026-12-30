import { Injectable, inject } from '@angular/core';
import { Firestore, doc, onSnapshot, runTransaction } from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { AppConstants } from '../shared/constants/app-constants';
import { DuelPlayer, DuelState, FighterIndex, clampDuelScore } from './duel.model';

export interface DuelStrike {
  sequence: number;
  attacker: FighterIndex;
  /** Power of the strike, and of the parry it ran into (0 if none). */
  power: number;
  parry: number;
}

export interface SharedDuel {
  players: DuelPlayer[];
  state: DuelState;
  lastStrike?: DuelStrike;
}

export interface ScoreChange {
  before: number;
  after: number;
}

/** Keeps the duel both players see in sync, and saves the league score. */
@Injectable({ providedIn: 'root' })
export class DuelStateService {
  private firestore = inject(Firestore);
  private authService = inject(AuthService);

  watch(matchId: string): Observable<SharedDuel> {
    return new Observable<SharedDuel>((subscriber) =>
      onSnapshot(
        this.matchRef(matchId),
        (snapshot) => {
          const data = snapshot.data() as SharedDuel | undefined;
          if (data?.state) subscriber.next(data);
        },
        (error) => subscriber.error(error),
      ),
    );
  }

  /** Applies a move in a transaction, so simultaneous moves are not lost. */
  update(matchId: string, move: (state: DuelState) => DuelState, strikeAttacker?: FighterIndex): Promise<DuelState> {
    const ref = this.matchRef(matchId);
    return runTransaction(this.firestore, async (transaction) => {
      const data = (await transaction.get(ref)).data() as SharedDuel | undefined;
      if (!data?.state) throw new Error('Duel not found');
      const state = move(data.state);
      if (state !== data.state) {
        if (strikeAttacker !== undefined) {
          const { fighters } = data.state;
          const lastStrike: DuelStrike = {
            sequence: (data.lastStrike?.sequence ?? 0) + 1,
            attacker: strikeAttacker,
            power: fighters[strikeAttacker].power,
            parry: fighters[strikeAttacker === 0 ? 1 : 0].parry,
          };
          transaction.update(ref, { state, lastStrike });
        } else {
          transaction.update(ref, { state });
        }
      }
      return state;
    });
  }

  async addScore(uid: string, points: number): Promise<ScoreChange> {
    const local = this.authService.getUserProfileFromLocal();
    if (!local || local.uid !== uid) throw new Error('Player profile not found');

    let change: ScoreChange;
    if (this.authService.isGuest(local)) {
      const before = clampDuelScore(local.duelScore);
      change = { before, after: clampDuelScore(before + points) };
    } else {
      const ref = doc(this.firestore, AppConstants.FB_REF_USERS, uid);
      change = await runTransaction(this.firestore, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw new Error('User profile not found');
        const before = clampDuelScore(snapshot.data()['duelScore']);
        const after = clampDuelScore(before + points);
        transaction.update(ref, { duelScore: after });
        return { before, after };
      });
    }

    const latest = this.authService.getUserProfileFromLocal();
    if (latest?.uid === uid) {
      this.authService.saveUserProfileInLocal({ ...latest, duelScore: change.after });
    }
    return change;
  }

  private matchRef(matchId: string) {
    return doc(this.firestore, AppConstants.FB_REF_DUEL_MATCHES, matchId);
  }
}
