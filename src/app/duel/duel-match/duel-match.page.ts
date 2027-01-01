import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { AlertController, IonContent } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { DuelMatchmakingService } from '../duel-matchmaking.service';
import { DuelStateService } from '../duel-state.service';
import {
  DUEL_LOSS_POINTS,
  DUEL_PARRY_MS,
  DUEL_POWER_STEP,
  DUEL_ROUND_MS,
  DuelLeague,
  DuelMatch,
  DuelQuestion,
  DuelRequest,
  DuelResponse,
  DuelScoreResult,
  DuelState,
  DuelStrike,
  FighterIndex,
  getDuelLeague,
  newDuel,
  parriedDamage,
  strikeDamage,
} from '../duel.model';

export const VERSUS_DURATION_MS = 3000;
export const ANSWER_FEEDBACK_MS = 1000;
export const STRIKE_EFFECT_MS = 1000;
/** How often the server is told this player is still here. */
export const HEARTBEAT_MS = 10000;

interface DuelResult {
  won: boolean;
  points: number;
  score: number;
  league: DuelLeague;
  unrated?: DuelScoreResult['unrated'];
}

@Component({
  selector: 'app-duel-match',
  templateUrl: './duel-match.page.html',
  styleUrls: ['./duel-match.page.scss'],
  imports: [IonContent],
})
export class DuelMatchPage implements OnDestroy {
  private matchmaking = inject(DuelMatchmakingService);
  private duelStates = inject(DuelStateService);
  private alertController = inject(AlertController);
  private router = inject(Router);
  private versusTimer: ReturnType<typeof setTimeout> | undefined;
  private feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  private strikeTimer: ReturnType<typeof setTimeout> | undefined;
  private parryTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private clockTimer: ReturnType<typeof setInterval> | undefined;
  private parryPending = false;
  private pingPending = false;
  private nextDeadlinePingAt = 0;
  private lastServerNow = 0;
  private subscription: Subscription | undefined;
  private selfIndex: FighterIndex = 0;
  private settled = false;
  private nextQuestion: DuelQuestion | undefined;
  private lastStrikeSequence = 0;

  readonly portrait = 'assets/img/Golden Knight Castle Medallion.webp';
  readonly strikeDamage = strikeDamage;
  readonly match = signal<DuelMatch | null>(null);
  readonly phase = signal<'versus' | 'duel'>('versus');
  readonly duel = signal<DuelState>(newDuel());
  /** Fighters as seen on this screen: yourself first, then the opponent. */
  readonly fighters = computed(() => {
    const { fighters } = this.duel();
    return [fighters[this.selfIndex], fighters[this.selfIndex === 0 ? 1 : 0]];
  });
  readonly ready = signal(false);
  readonly roundEndsAt = signal<number | null>(null);
  readonly serverClock = signal(0);
  readonly clockOffset = signal(0);
  readonly roundSeconds = computed(() => {
    const deadline = this.roundEndsAt();
    return deadline === null ? 99 : Math.max(0, Math.min(99, Math.ceil((deadline - this.serverClock()) / 1000)));
  });
  readonly roundStarted = computed(() => {
    const deadline = this.roundEndsAt();
    return this.serverClock() > 0 && deadline !== null && this.serverClock() >= deadline - DUEL_ROUND_MS;
  });
  readonly question = signal<DuelQuestion | null>(null);
  /** `correct` stays unknown until the server has checked the answer. */
  readonly chosen = signal<{ option: number; correct?: boolean } | null>(null);
  readonly result = signal<DuelResult | null>(null);
  readonly errorMessage = signal('');
  readonly lightning = signal<{
    sequence: number;
    fromOpponent: boolean;
    shielded: boolean;
    hurt: boolean;
  } | null>(null);

  ionViewWillEnter(): void {
    const match = this.matchmaking.match();
    if (!match) {
      this.leave();
      return;
    }
    this.stop();
    this.match.set(match);
    this.duel.set(newDuel());
    this.phase.set('versus');
    this.selfIndex = 0;
    this.settled = false;
    this.nextQuestion = undefined;
    this.parryPending = false;
    this.pingPending = false;
    this.nextDeadlinePingAt = 0;
    this.lastServerNow = 0;
    this.ready.set(false);
    this.roundEndsAt.set(null);
    this.serverClock.set(0);
    this.clockOffset.set(0);
    this.question.set(null);
    this.chosen.set(null);
    this.result.set(null);
    this.errorMessage.set('');
    this.lastStrikeSequence = 0;
    this.lightning.set(null);
    // Browsers that cannot lock orientation rely on the CSS rotation instead.
    ScreenOrientation.lock({ orientation: 'landscape' }).catch(() => undefined);
    this.versusTimer = setTimeout(() => this.phase.set('duel'), VERSUS_DURATION_MS);
    this.watch(match);
    this.heartbeatTimer = setInterval(() => void this.ping(), HEARTBEAT_MS);
    this.clockTimer = setInterval(() => this.tickClock(), 250);
    void this.ping();
  }

  ionViewWillLeave(): void {
    // Walking away from an unfinished duel counts as a loss.
    void this.giveUp();
    this.stop();
    this.matchmaking.match.set(null);
    ScreenOrientation.unlock().catch(() => undefined);
  }

  ngOnDestroy(): void {
    this.stop();
  }

  async answer(option: number): Promise<void> {
    const match = this.match();
    const question = this.question();
    if (!match || !question || !this.canAnswer()) return;
    this.chosen.set({ option });
    const response = await this.send({ action: 'answer', matchId: match.id, number: question.number, option });
    if (this.match()?.id !== match.id) return;
    if (!response) {
      // Not delivered, so the same question can be answered again.
      this.chosen.set(null);
      return;
    }
    if (response.correct === undefined) {
      // The server had already counted an answer to this question.
      this.chosen.set(null);
      this.setQuestion(response.question);
      return;
    }
    if (response.question && (!this.nextQuestion || response.question.number >= this.nextQuestion.number)) {
      this.nextQuestion = response.question;
    }
    this.chosen.set({ option, correct: response.correct });
    this.feedbackTimer = setTimeout(() => {
      this.chosen.set(null);
      this.setQuestion(this.nextQuestion);
    }, ANSWER_FEEDBACK_MS);
  }

  canStrike(): boolean {
    return this.ready() && this.roundStarted() && this.roundSeconds() > 0 &&
      this.duel().winner === null && strikeDamage(this.fighters()[0].power) > 0;
  }

  canAnswer(): boolean {
    const question = this.question();
    return this.ready() && this.roundStarted() && this.roundSeconds() > 0 &&
      this.duel().winner === null && !this.chosen() && !!question &&
      question.expiresAt > this.serverClock();
  }

  strikeLabel(power: number): string {
    switch (strikeDamage(power)) {
      case 10: return 'Low Strike';
      case 25: return 'High Strike';
      case 50: return 'Special Strike';
      case 80: return 'Critical Strike';
      default: return 'Strike';
    }
  }

  async strikeOpponent(): Promise<void> {
    const match = this.match();
    if (!match || !this.canStrike()) return;
    await this.send({ action: 'strike', matchId: match.id });
  }

  canParry(): boolean {
    const self = this.fighters()[0];
    return this.ready() && this.roundStarted() && this.roundSeconds() > 0 &&
      this.duel().winner === null && !self.parry && self.power >= DUEL_POWER_STEP;
  }

  async parryStrikes(): Promise<void> {
    const match = this.match();
    if (!match || this.parryPending || !this.canParry()) return;
    this.parryPending = true;
    clearTimeout(this.parryTimer);
    if (await this.send({ action: 'parry', matchId: match.id })) {
      // The server decides when the parry is over; ask once that time has passed.
      if (this.subscription) this.parryTimer = setTimeout(() => void this.ping(), DUEL_PARRY_MS);
    }
    this.parryPending = false;
  }

  async confirmLeave(): Promise<void> {
    const alert = await this.alertController.create({
      cssClass: 'river-alert',
      header: 'Leave duel?',
      message: `Leaving counts as a loss and costs ${-DUEL_LOSS_POINTS} league points.`,
      buttons: [
        { text: 'CANCEL', role: 'cancel', cssClass: 'ask-btn-success' },
        { text: 'LEAVE', role: 'confirm', cssClass: 'ask-btn-danger' },
      ],
      mode: 'ios',
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'confirm') await this.giveUp();
  }

  leave(): void {
    void this.router.navigateByUrl('tabs/home/duel', { replaceUrl: true });
  }

  private watch(match: DuelMatch): void {
    this.subscription = this.duelStates.watch(match.id).subscribe({
      next: ({ players, state, lastStrike, results, roundEndsAt }) => {
        this.selfIndex = players[1].uid === match.self.uid ? 1 : 0;
        this.duel.set(state);
        const previousDeadline = this.roundEndsAt();
        this.roundEndsAt.set(roundEndsAt ?? null);
        this.ready.set(true);
        if (roundEndsAt && roundEndsAt !== previousDeadline && !this.question()?.expiresAt) void this.ping();
        if (lastStrike && lastStrike.sequence > this.lastStrikeSequence) {
          this.showStrike(lastStrike);
        }
        void this.finish(match, state, results);
      },
      error: (error) => {
        console.error('Unable to follow the duel:', error);
        this.errorMessage.set('Lost the connection to this duel.');
      },
    });
  }

  /** Tells the server we are still here; it also ends expired parries and absent opponents. */
  private async ping(): Promise<void> {
    const match = this.match();
    if (!match || this.settled || this.pingPending) return;
    this.pingPending = true;
    try {
      const response = await this.send({ action: 'ping', matchId: match.id });
      if (!response || this.match()?.id !== match.id) return;
      const { question } = response;
      if (question && this.chosen()) {
        if (!this.nextQuestion || question.number > this.nextQuestion.number) this.nextQuestion = question;
      } else {
        this.setQuestion(question);
      }
      await this.finish(match, response.state, response.results);
    } finally {
      this.pingPending = false;
    }
  }

  private setQuestion(question?: DuelQuestion): void {
    if (question && question.number >= (this.question()?.number ?? 0)) this.question.set(question);
  }

  private tickClock(): void {
    if (!this.lastServerNow || this.settled) return;
    const now = Date.now() + this.clockOffset();
    this.serverClock.set(now);
    const deadline = this.roundEndsAt();
    const question = this.question();
    const expired = (deadline !== null && (now >= deadline || !question?.expiresAt)) ||
      (!this.chosen() && !!question?.expiresAt && now >= question.expiresAt);
    if (expired && now >= this.nextDeadlinePingAt) {
      this.nextDeadlinePingAt = now + 1000;
      void this.ping();
    }
  }

  private async send(request: Extract<DuelRequest, { matchId: string }>): Promise<DuelResponse | undefined> {
    try {
      const response = await this.duelStates.act(request);
      if (response.serverNow !== undefined && response.serverNow >= this.lastServerNow) {
        this.lastServerNow = response.serverNow;
        this.clockOffset.set(response.serverNow - Date.now());
        this.serverClock.set(response.serverNow);
      }
      this.errorMessage.set('');
      return response;
    } catch (error) {
      console.error('Unable to reach the duel:', error);
      this.errorMessage.set('Could not reach the duel. Check your connection.');
      return undefined;
    }
  }

  private showStrike(strikeEvent: DuelStrike): void {
    this.lastStrikeSequence = strikeEvent.sequence;
    clearTimeout(this.strikeTimer);
    this.lightning.set({
      sequence: strikeEvent.sequence,
      fromOpponent: strikeEvent.attacker !== this.selfIndex,
      shielded: strikeEvent.parry > 0,
      hurt: parriedDamage(strikeEvent.power, strikeEvent.parry) > 0,
    });
    this.strikeTimer = setTimeout(() => this.lightning.set(null), STRIKE_EFFECT_MS);
  }

  private async giveUp(): Promise<void> {
    const match = this.match();
    if (!match || this.settled) return;
    const response = await this.send({ action: 'leave', matchId: match.id });
    // The opponent may have finished the duel first.
    if (response) await this.finish(match, response.state, response.results);
  }

  /** Shows the outcome the server decided, and the points it gave, once per duel. */
  private async finish(match: DuelMatch, state?: DuelState, results?: DuelScoreResult[]): Promise<void> {
    if (!state || state.winner === null || !results) return;
    const current = this.match()?.id === match.id;
    if (current && this.settled) return;
    const { before, after, unrated } = results[this.selfIndex];
    const league = getDuelLeague(after);
    this.duelStates.saveScore(match.self.uid, after);
    if (current) {
      this.settled = true;
      clearInterval(this.heartbeatTimer);
      clearInterval(this.clockTimer);
      this.result.set({
        won: state.winner === this.selfIndex,
        points: after - before,
        score: after,
        league,
        unrated,
      });
    }
    const previous = getDuelLeague(before);
    if (previous !== league) await this.announceLeague(previous, league, after > before);
  }

  private async announceLeague(from: DuelLeague, to: DuelLeague, promoted: boolean): Promise<void> {
    const alert = await this.alertController.create({
      cssClass: 'river-alert',
      header: promoted ? 'League Up!' : 'League Down',
      message: `You passed from ${from} to ${to}.`,
      buttons: ['OK'],
      mode: 'ios',
    });
    await alert.present();
  }

  private stop(): void {
    clearTimeout(this.versusTimer);
    clearTimeout(this.feedbackTimer);
    clearTimeout(this.strikeTimer);
    clearTimeout(this.parryTimer);
    clearInterval(this.heartbeatTimer);
    clearInterval(this.clockTimer);
    this.lightning.set(null);
    this.subscription?.unsubscribe();
    this.subscription = undefined;
  }
}
