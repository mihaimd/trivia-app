import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { AlertController, IonContent } from '@ionic/angular';
import { Subscription } from 'rxjs';
import { OptionInterface, QuestionInterface } from '../../interfaces/chapter-interface';
import { DataService } from '../../services/data.service';
import { DuelMatchmakingService } from '../duel-matchmaking.service';
import { DuelStateService, DuelStrike } from '../duel-state.service';
import {
  DUEL_LOSS_POINTS,
  DUEL_POWER_STEP,
  DUEL_WIN_POINTS,
  DuelLeague,
  DuelMatch,
  DuelState,
  FighterIndex,
  answerQuestion,
  endParry,
  forfeit,
  getDuelLeague,
  newDuel,
  parriedDamage,
  parry,
  seededShuffle,
  strike,
  strikeDamage,
} from '../duel.model';

export const VERSUS_DURATION_MS = 3000;
export const ANSWER_FEEDBACK_MS = 1000;
export const STRIKE_EFFECT_MS = 1000;
export const PARRY_DURATION_MS = 5000;
const PARRY_RETRY_MS = 1000;
// Placeholder until the duel has its own question file.
const DUEL_QUESTIONS_CAMPAIGN = 1;

interface DuelResult {
  won: boolean;
  points: number | null;
  score: number | null;
  league: DuelLeague | null;
}

type Option = OptionInterface;

@Component({
  selector: 'app-duel-match',
  templateUrl: './duel-match.page.html',
  styleUrls: ['./duel-match.page.scss'],
  imports: [IonContent],
})
export class DuelMatchPage implements OnDestroy {
  private matchmaking = inject(DuelMatchmakingService);
  private duelStates = inject(DuelStateService);
  private dataService = inject(DataService);
  private alertController = inject(AlertController);
  private router = inject(Router);
  private versusTimer: ReturnType<typeof setTimeout> | undefined;
  private feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  private strikeTimer: ReturnType<typeof setTimeout> | undefined;
  private parryTimer: ReturnType<typeof setTimeout> | undefined;
  private parryPending = false;
  private subscription: Subscription | undefined;
  private selfIndex: FighterIndex = 0;
  private settled = false;
  private questions: QuestionInterface[] = [];
  private questionNumber = signal(0);
  private lastStrikeSequence = 0;

  readonly portrait = 'assets/img/Golden Knight Castle Medallion.png';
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
  readonly question = signal<QuestionInterface | null>(null);
  readonly chosen = signal<Option | null>(null);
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
    this.questions = [];
    this.questionNumber.set(0);
    this.ready.set(false);
    this.question.set(null);
    this.chosen.set(null);
    this.result.set(null);
    this.errorMessage.set('');
    this.lastStrikeSequence = 0;
    this.lightning.set(null);
    // Browsers that cannot lock orientation rely on the CSS rotation instead.
    ScreenOrientation.lock({ orientation: 'landscape' }).catch(() => undefined);
    this.versusTimer = setTimeout(() => this.phase.set('duel'), VERSUS_DURATION_MS);
    void this.loadQuestions(match);
    this.watch(match);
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

  async answer(option: Option): Promise<void> {
    if (!this.ready() || this.chosen() || this.duel().winner !== null) return;
    this.chosen.set(option);
    this.feedbackTimer = setTimeout(() => this.nextQuestion(), ANSWER_FEEDBACK_MS);
    await this.move((state) => answerQuestion(state, this.selfIndex, option.correct));
  }

  canStrike(): boolean {
    return this.ready() && this.duel().winner === null && strikeDamage(this.fighters()[0].power) > 0;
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
    if (!this.canStrike()) return;
    const attacker = this.selfIndex;
    await this.move((state) => strike(state, attacker), attacker);
  }

  canParry(): boolean {
    const self = this.fighters()[0];
    return this.ready() && this.duel().winner === null && !self.parry && self.power >= DUEL_POWER_STEP;
  }

  async parryStrikes(): Promise<void> {
    if (this.parryPending || !this.canParry()) return;
    this.parryPending = true;
    clearTimeout(this.parryTimer);
    const self = this.selfIndex;
    if (await this.move((state) => parry(state, self))) this.endParryAfter(PARRY_DURATION_MS);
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

  private async loadQuestions(match: DuelMatch): Promise<void> {
    try {
      const all = await this.dataService.getQuestionsByCampaignIdFromJsonFile(DUEL_QUESTIONS_CAMPAIGN);
      if (this.match()?.id !== match.id) return;
      // The placeholder file repeats some questions; keep the first copy of each.
      const unique = all.filter(
        (item, index) => all.findIndex((other) => other.question === item.question) === index,
      );
      this.questions = seededShuffle(unique, match.id);
      this.showQuestion();
    } catch (error) {
      console.error('Unable to load duel questions:', error);
      this.errorMessage.set('Could not load the questions.');
    }
  }

  private watch(match: DuelMatch): void {
    this.subscription = this.duelStates.watch(match.id).subscribe({
      next: ({ players, state, lastStrike }) => {
        this.selfIndex = players[1].uid === match.self.uid ? 1 : 0;
        this.duel.set(state);
        this.ready.set(true);
        if (lastStrike && lastStrike.sequence > this.lastStrikeSequence) {
          this.showStrike(lastStrike);
        }
        if (state.winner !== null) void this.finish(state.winner === this.selfIndex);
      },
      error: (error) => {
        console.error('Unable to follow the duel:', error);
        this.errorMessage.set('Lost the connection to this duel.');
      },
    });
  }

  private nextQuestion(): void {
    this.questionNumber.update((value) => value + 1);
    this.chosen.set(null);
    this.showQuestion();
  }

  private showQuestion(): void {
    // Start over when the file runs out.
    this.question.set(this.questions[this.questionNumber() % this.questions.length] ?? null);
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

  /** Each player ends their own parry, so differences between device clocks do not matter. */
  private endParryAfter(delay: number): void {
    const self = this.selfIndex;
    this.parryTimer = setTimeout(async () => {
      const ended = await this.move((state) => endParry(state, self));
      if (!ended && this.subscription) this.endParryAfter(PARRY_RETRY_MS);
    }, delay);
  }

  private async move(change: (state: DuelState) => DuelState, strikeAttacker?: FighterIndex): Promise<boolean> {
    const match = this.match();
    if (!match) return false;
    try {
      await this.duelStates.update(match.id, change, strikeAttacker);
      this.errorMessage.set('');
      return true;
    } catch (error) {
      console.error('Unable to update the duel:', error);
      this.errorMessage.set('Could not reach the duel. Check your connection.');
      return false;
    }
  }

  private async giveUp(): Promise<void> {
    const match = this.match();
    if (!match || this.settled) return;
    const self = this.selfIndex;
    try {
      const state = await this.duelStates.update(match.id, (current) => forfeit(current, self));
      // The opponent may have finished the duel first.
      await this.finish(state.winner === self);
    } catch (error) {
      console.error('Unable to forfeit the duel:', error);
      await this.finish(false);
    }
  }

  /** Applies the league points once per duel. */
  private async finish(won: boolean): Promise<void> {
    const match = this.match();
    if (!match || this.settled) return;
    this.settled = true;
    this.result.set({ won, points: null, score: null, league: null });

    try {
      const { before, after } = await this.duelStates.addScore(
        match.self.uid,
        won ? DUEL_WIN_POINTS : DUEL_LOSS_POINTS,
      );
      const league = getDuelLeague(after);
      if (this.match()?.id === match.id) {
        this.result.set({ won, points: after - before, score: after, league });
      }
      const previous = getDuelLeague(before);
      if (previous !== league) await this.announceLeague(previous, league, after > before);
    } catch (error) {
      console.error('Unable to save the league score:', error);
      this.errorMessage.set('Could not save your league score.');
    }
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
    this.lightning.set(null);
    this.subscription?.unsubscribe();
    this.subscription = undefined;
  }
}
