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
  private search: Subscription | undefined;

  readonly searching = signal(false);
  readonly errorMessage = signal('');
  readonly score = signal(DUEL_START_SCORE);
  readonly league = signal(getDuelLeague(DUEL_START_SCORE));

  ionViewWillEnter(): void {
    const score = clampDuelScore(this.authService.getUserProfileFromLocal()?.duelScore);
    this.score.set(score);
    this.league.set(getDuelLeague(score));
    this.errorMessage.set('');
  }

  ionViewWillLeave(): void {
    this.cancelSearch();
  }

  ngOnDestroy(): void {
    this.cancelSearch();
  }

  searchPartner(): void {
    const user = this.authService.getUserProfileFromLocal();
    if (!user || this.searching()) return;
    this.searching.set(true);
    this.errorMessage.set('');

    this.search = this.matchmaking
      .search({
        uid: user.uid,
        name: user.displayName || 'Player',
        score: clampDuelScore(user.duelScore),
      })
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
}
