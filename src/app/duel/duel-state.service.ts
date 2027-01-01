import { Injectable, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, doc, getDoc, onSnapshot } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Observable } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { AppConstants } from '../shared/constants/app-constants';
import { DuelRequest, DuelResponse, SharedDuel } from './duel.model';

/**
 * Talks to the server that runs the duels. The app only sends what the player
 * did and shows the outcome; it cannot write matches or scores itself.
 */
@Injectable({ providedIn: 'root' })
export class DuelStateService {
  private firestore = inject(Firestore);
  private functions = inject(Functions);
  private auth = inject(Auth);
  private authService = inject(AuthService);

  watch(matchId: string): Observable<SharedDuel> {
    return new Observable<SharedDuel>((subscriber) =>
      onSnapshot(
        doc(this.firestore, AppConstants.FB_REF_DUEL_MATCHES, matchId),
        (snapshot) => {
          const data = snapshot.data() as SharedDuel | undefined;
          if (data?.state) subscriber.next(data);
        },
        (error) => subscriber.error(error),
      ),
    );
  }

  async act(request: DuelRequest): Promise<DuelResponse> {
    const call = httpsCallable<DuelRequest, DuelResponse>(this.functions, 'duel');
    return (await call(request)).data;
  }

  /** The uid the server will see, or undefined if this player cannot duel. */
  async signedInUid(): Promise<string | undefined> {
    await this.auth.authStateReady();
    const user = this.auth.currentUser;
    if (!user || user.isAnonymous) return undefined;
    return this.authService.getUserProfileFromLocal()?.uid === user.uid ? user.uid : undefined;
  }

  /** Copies the server's league score into the local profile, for display. */
  async syncScore(): Promise<void> {
    const uid = await this.signedInUid();
    if (!uid) return;
    const snapshot = await getDoc(doc(this.firestore, AppConstants.FB_REF_DUEL_SCORES, uid));
    this.saveScore(uid, snapshot.data()?.['score']);
  }

  saveScore(uid: string, score: number | undefined): void {
    const profile = this.authService.getUserProfileFromLocal();
    if (profile?.uid !== uid || profile.duelScore === score) return;
    const updated = { ...profile, duelScore: score };
    // Firestore rejects profile writes containing undefined fields.
    if (score === undefined) delete updated.duelScore;
    this.authService.saveUserProfileInLocal(updated);
  }
}
