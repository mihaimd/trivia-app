import { Component, OnDestroy, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonButtons,
  IonContent,
  IonHeader,
  IonMenuButton,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { Subscription } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { DuelMatchmakingService } from '../duel-matchmaking.service';
import { DuelStateService } from '../duel-state.service';
import { DUEL_START_SCORE, clampDuelScore, getDuelLeague } from '../duel.model';

@Component({
  selector: 'app-duel-how-to',
  templateUrl: './duel-how-to.page.html',
  styleUrls: ['./duel-how-to.page.scss'],
  imports: [
    IonContent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonMenuButton,
    IonSpinner,
  ],
})
export class DuelHowToPage implements OnDestroy {
  private authService = inject(AuthService);
  private matchmaking = inject(DuelMatchmakingService);
  private router = inject(Router);
  private duelStates = inject(DuelStateService);
  private search: Subscription | undefined;
  private starting = false;

  readonly searching = signal(false);
  readonly errorMessage = signal('');
  readonly needsSignIn = signal(false);
  readonly score = signal(DUEL_START_SCORE);
  readonly league = signal(getDuelLeague(DUEL_START_SCORE));

  ionViewWillEnter(): void {
    this.showScore();
    this.errorMessage.set('');
    this.needsSignIn.set(false);
    this.duelStates
      .syncScore()
      .then(() => this.showScore())
      .catch((error) => console.warn('Unable to load the duel score:', error));
  }

  ionViewWillLeave(): void {
    this.cancelSearch();
  }

  ngOnDestroy(): void {
    this.cancelSearch();
  }

  async searchPartner(): Promise<void> {
    if (this.starting || this.searching()) return;
    this.starting = true;
    this.errorMessage.set('');
    this.searching.set(true);
    const uid = await this.duelStates.signedInUid().catch(() => undefined);
    this.starting = false;
    // Cancelled, or left the page, while checking.
    if (!this.searching()) return;
    this.needsSignIn.set(!uid);
    if (!uid) {
      this.searching.set(false);
      return;
    }

    this.search = this.matchmaking
      .search()
      .subscribe({
        next: (match) => {
          this.matchmaking.match.set(match);
          this.searching.set(false);
          void this.router.navigateByUrl('tabs/home/duel/match');
        },
        error: (error) => {
          console.error('Duel matchmaking failed:', error);
          this.searching.set(false);
          this.errorMessage.set('Could not search for a duel partner. Please try again.');
        },
      });
  }

  cancelSearch(): void {
    this.search?.unsubscribe();
    this.search = undefined;
    this.searching.set(false);
  }

  goToSignIn(): void {
    void this.router.navigateByUrl('tabs/profile');
  }

  private showScore(): void {
    const score = clampDuelScore(this.authService.getUserProfileFromLocal()?.duelScore);
    this.score.set(score);
    this.league.set(getDuelLeague(score));
  }
}
