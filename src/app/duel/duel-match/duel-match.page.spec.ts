import { signal } from '@angular/core';
import { TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { Subject } from 'rxjs';
import { DuelMatchmakingService } from '../duel-matchmaking.service';
import { DuelStateService } from '../duel-state.service';
import {
  DUEL_PARRY_MS,
  DUEL_QUESTION_MS,
  DUEL_ROUND_MS,
  DuelMatch,
  DuelRequest,
  DuelResponse,
  DuelScoreResult,
  DuelState,
  DuelStrike,
  SharedDuel,
  answerQuestion,
  endParry,
  forfeit,
  newDuel,
  parry,
  strike,
} from '../duel.model';
import {
  ANSWER_FEEDBACK_MS,
  DuelMatchPage,
  HEARTBEAT_MS,
  STRIKE_EFFECT_MS,
  VERSUS_DURATION_MS,
} from './duel-match.page';

describe('DuelMatchPage', () => {
  const match: DuelMatch = {
    id: 'match',
    self: { uid: 'a', name: 'Alice', score: 2450 },
    opponent: { uid: 'b', name: 'Bob', score: 2460 },
  };
  // Alice is the second player in the shared document.
  const players = [match.opponent, match.self];

  let shared: Subject<SharedDuel>;
  let state: DuelState;
  let lastStrike: DuelStrike | undefined;
  let roundEndsAt: number;
  let duelStates: jasmine.SpyObj<DuelStateService>;
  let alerts: jasmine.SpyObj<AlertController>;

  const results = (): DuelScoreResult[] => [0, 1].map((player) => ({
    before: 2450,
    after: state.winner === player ? 2550 : 2400,
  }));
  const publish = () =>
    shared.next({
      players,
      uids: ['b', 'a'],
      state,
      lastStrike,
      roundEndsAt,
      ...(state.winner !== null ? { results: results() } : {}),
    });

  /** Stands in for the Cloud Function. The first option is always the correct one. */
  function server() {
    let number = 0;
    let parryEndsAt = 0;
    let questionEndsAt = Date.now() + VERSUS_DURATION_MS + DUEL_QUESTION_MS;
    return async (request: DuelRequest): Promise<DuelResponse> => {
      const before = state;
      const response: DuelResponse = {};
      if (state.fighters[1].parry && Date.now() >= parryEndsAt) state = endParry(state, 1);
      if (Date.now() >= questionEndsAt) {
        state = answerQuestion(state, 1, false);
        number++;
        questionEndsAt = Date.now() + DUEL_QUESTION_MS;
      }
      switch (request.action) {
        case 'answer':
          response.correct = request.option === 0;
          state = answerQuestion(state, 1, response.correct);
          number++;
          questionEndsAt = Date.now() + ANSWER_FEEDBACK_MS + DUEL_QUESTION_MS;
          break;
        case 'strike':
          lastStrike = {
            sequence: (lastStrike?.sequence ?? 0) + 1,
            attacker: 1,
            power: state.fighters[1].power,
            parry: state.fighters[0].parry,
          };
          state = strike(state, 1);
          break;
        case 'parry':
          state = parry(state, 1);
          parryEndsAt = Date.now() + DUEL_PARRY_MS;
          break;
        case 'leave':
          state = forfeit(state, 1);
          break;
      }
      if (state !== before) publish();
      return {
        ...response,
        state,
        serverNow: Date.now(),
        question: { number, text: `Question ${number}?`, options: ['Yes', 'No'], expiresAt: questionEndsAt },
        ...(state.winner !== null ? { results: results() } : {}),
      };
    };
  }

  function open() {
    shared = new Subject<SharedDuel>();
    state = newDuel();
    lastStrike = undefined;
    roundEndsAt = Date.now() + VERSUS_DURATION_MS + DUEL_ROUND_MS;
    duelStates = jasmine.createSpyObj<DuelStateService>('DuelStateService', ['watch', 'act', 'saveScore']);
    duelStates.watch.and.returnValue(shared);
    duelStates.act.and.callFake(server());
    alerts = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    alerts.create.and.resolveTo({ present: () => Promise.resolve() } as HTMLIonAlertElement);

    TestBed.configureTestingModule({
      providers: [
        { provide: DuelMatchmakingService, useValue: { match: signal(match) } },
        { provide: DuelStateService, useValue: duelStates },
        { provide: AlertController, useValue: alerts },
        { provide: Router, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(DuelMatchPage);
    const element: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.ionViewWillEnter();
    publish();
    tick();
    fixture.detectChanges();
    const bars = () => Array.from(element.querySelectorAll('[role="progressbar"]'))
      .map((bar) => bar.getAttribute('aria-valuenow'));
    const press = (selector: string) => {
      element.querySelector<HTMLButtonElement>(selector)!.click();
      tick();
      fixture.detectChanges();
    };
    return { fixture, element, bars, press };
  }

  // Runs out the one-off timers, then drops the heartbeat, which runs until the duel ends.
  const end = () => {
    tick(HEARTBEAT_MS);
    discardPeriodicTasks();
  };

  it('shows the versus screen for 3 seconds, then both fighters', fakeAsync(() => {
    const { fixture, element, bars } = open();

    tick(VERSUS_DURATION_MS - 1);
    fixture.detectChanges();
    expect(element.querySelector('.vs')).not.toBeNull();
    expect(element.querySelector('.arena')).toBeNull();

    tick(1);
    fixture.detectChanges();
    expect(bars()).toEqual(['100', '0', '100', '0']);
    const masks = Array.from(element.querySelectorAll<HTMLElement>('.health-mask'));
    expect(masks.map((mask) => mask.style.width)).toEqual(['0%', '100%', '0%', '100%']);
    expect(element.textContent).toContain('Alice');
    expect(element.textContent).toContain('Bob');
    end();
  }));

  it('shows the round countdown and advances an unanswered question after 10 seconds', fakeAsync(() => {
    const { fixture, element, press } = open();
    tick(VERSUS_DURATION_MS);
    fixture.detectChanges();
    expect(element.querySelector('.round-timer')?.textContent?.trim()).toBe('99');
    press('.option');
    tick(ANSWER_FEEDBACK_MS);
    fixture.detectChanges();
    expect(state.fighters[1].power).toBe(20);
    expect(element.querySelector('.question')?.textContent).toContain('Question 1?');
    tick(DUEL_QUESTION_MS - 1);
    fixture.detectChanges();
    expect(state.fighters[1].power).toBe(20);
    expect(element.querySelector('.round-timer')?.textContent?.trim()).toBe('89');
    tick(1);
    fixture.detectChanges();
    expect(state.fighters[1].power).toBe(0);
    expect(element.querySelector('.question')?.textContent).toContain('Question 2?');
    end();
  }));

  it('charges power with correct answers and strikes the opponent with it', fakeAsync(() => {
    const { fixture, element, bars, press } = open();
    tick(VERSUS_DURATION_MS);
    fixture.detectChanges();
    const strikeButton = () => element.querySelector<HTMLButtonElement>('.strike')!;

    press('.option');
    expect(strikeButton().disabled).toBeTrue();
    tick(ANSWER_FEEDBACK_MS);
    fixture.detectChanges();
    press('.option');
    expect(bars()).toEqual(['100', '40', '100', '0']);

    press('.strike');
    expect(bars()).toEqual(['100', '0', '90', '0']);
    const masks = Array.from(element.querySelectorAll<HTMLElement>('.health-mask'));
    expect(masks.map((mask) => mask.style.width)).toEqual(['0%', '100%', '10%', '100%']);
    expect(state.fighters[0].hp).toBe(90);
    end();
  }));

  it('pulses each power bar at 40% and stops when a wrong answer resets power', fakeAsync(() => {
    const { fixture, element, bars, press } = open();
    tick(VERSUS_DURATION_MS);
    fixture.detectChanges();
    const powerBars = () => Array.from(element.querySelectorAll('.power-gradient'));

    press('.option');
    expect(powerBars()[0].classList.contains('critical')).toBeFalse();
    tick(ANSWER_FEEDBACK_MS);
    fixture.detectChanges();
    press('.option');
    expect(powerBars()[0].classList.contains('critical')).toBeTrue();
    expect(getComputedStyle(powerBars()[0]).animationName).toBe('pulse');
    expect(powerBars()[1].classList.contains('critical')).toBeFalse();

    state.fighters[0].power = 40;
    state = { ...state };
    publish();
    fixture.detectChanges();
    expect(powerBars()[1].classList.contains('critical')).toBeTrue();

    tick(ANSWER_FEEDBACK_MS);
    fixture.detectChanges();
    press('.option:nth-child(2)');
    expect(bars()).toEqual(['100', '0', '100', '40']);
    expect(powerBars()[0].classList.contains('critical')).toBeFalse();
    expect(powerBars()[1].classList.contains('critical')).toBeTrue();
    end();
  }));

  it('pulses a health bar once it drops to 20%', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, fighters: [{ ...state.fighters[0], hp: 25 }, { ...state.fighters[1], hp: 20 }] };
    publish();
    fixture.detectChanges();

    // Alice is the second player in the shared document, so she is shown first with 20%.
    const [own, opponent] = Array.from(element.querySelectorAll('.filling.gradient'));
    expect(getComputedStyle(own).animationName).toBe('pulse');
    expect(opponent.classList.contains('critical')).toBeFalse();
    end();
  }));

  it('labels each fighter strike according to their power', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    const cases = [
      { power: 0, label: 'Strike' },
      { power: 20, label: 'Strike' },
      { power: 40, label: 'Low Strike' },
      { power: 60, label: 'High Strike' },
      { power: 80, label: 'Special Strike' },
      { power: 100, label: 'Critical Strike' },
    ];
    for (const { power, label } of cases) {
      state = { ...state, fighters: [{ ...state.fighters[0], power }, { ...state.fighters[1], power }] };
      publish();
      fixture.detectChanges();
      const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>('.strike'));
      expect(buttons.map((button) => button.textContent?.trim())).toEqual([label, label]);
      expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
        `Alice ${label}`, `Bob ${label}`,
      ]);
      expect(buttons[0].disabled).toBe(power < 40);
      expect(buttons[1].disabled).toBeTrue();
    }
    end();
  }));

  it('shows each successful strike for one second in the attacker direction', fakeAsync(() => {
    const { fixture, element, press } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, fighters: [{ ...state.fighters[0] }, { ...state.fighters[1], power: 40 }] };
    publish();
    fixture.detectChanges();

    press('.strike');
    let lightning = element.querySelector<HTMLImageElement>('.lightning');
    expect(lightning).not.toBeNull();
    expect(lightning?.getAttribute('src')).toBe('assets/img/lightning_shoot_left_to_right_once.webp?strike=1');
    expect(lightning?.classList.contains('from-opponent')).toBeFalse();
    expect(state.fighters[1].power).toBe(0);
    const portraits = () => Array.from(element.querySelectorAll<HTMLImageElement>('.fighter .portrait'));
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([false, true]);
    expect(element.querySelector('.sword')?.getAttribute('alt')).toBe('Alice strikes');
    expect(getComputedStyle(portraits()[1]).filter).toContain('rgb(255, 0, 0)');

    tick(STRIKE_EFFECT_MS - 1);
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).not.toBeNull();
    tick(1);
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).toBeNull();
    expect(element.querySelector('.sword')).toBeNull();
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([false, false]);

    publish();
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).toBeNull();

    lastStrike = { sequence: 2, attacker: 0, power: 40, parry: 0 };
    publish();
    fixture.detectChanges();
    lightning = element.querySelector<HTMLImageElement>('.lightning');
    expect(lightning?.classList.contains('from-opponent')).toBeTrue();
    expect(lightning?.getAttribute('src')).toContain('strike=2');
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([true, false]);
    expect(element.querySelector('.sword')?.getAttribute('alt')).toBe('Bob strikes');

    tick(STRIKE_EFFECT_MS / 2);
    lastStrike = { sequence: 3, attacker: 1, power: 40, parry: 0 };
    publish();
    fixture.detectChanges();
    expect(element.querySelector('.lightning')?.classList.contains('from-opponent')).toBeFalse();
    expect(element.querySelector('.lightning')?.getAttribute('src')).toContain('strike=3');
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([false, true]);
    tick(STRIKE_EFFECT_MS / 2);
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).not.toBeNull();
    tick(STRIKE_EFFECT_MS / 2);
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).toBeNull();
    end();
  }));

  it('spends power on a parry that lasts five seconds', fakeAsync(() => {
    const { fixture, element, bars, press } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, fighters: [state.fighters[0], { ...state.fighters[1], power: 20 }] };
    publish();
    fixture.detectChanges();

    press('.parry');
    expect(state.fighters[1]).toEqual(jasmine.objectContaining({ power: 0, parry: 20 }));
    expect(bars()).toEqual(['100', '0', '100', '0']);
    expect(element.querySelector('.parry')?.classList.contains('active')).toBeTrue();

    tick(DUEL_PARRY_MS - 1);
    expect(state.fighters[1].parry).toBe(20);
    tick(1);
    fixture.detectChanges();
    expect(state.fighters[1].parry).toBe(0);
    expect(element.querySelector('.parry')?.classList.contains('active')).toBeFalse();
    end();
  }));

  it('shows a shield on a parrying target, and red only if damage got through', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    const red = () => element.querySelectorAll('.taking-damage').length;

    lastStrike = { sequence: 1, attacker: 0, power: 40, parry: 40 };
    publish();
    fixture.detectChanges();
    expect(element.querySelector('.shield')?.getAttribute('alt')).toBe('Alice parried');
    expect(red()).toBe(0);
    tick(STRIKE_EFFECT_MS);
    fixture.detectChanges();
    expect(element.querySelector('.shield')).toBeNull();

    lastStrike = { sequence: 2, attacker: 1, power: 60, parry: 20 };
    publish();
    fixture.detectChanges();
    expect(element.querySelector('.shield')?.getAttribute('alt')).toBe('Bob parried');
    expect(red()).toBe(1);
    end();
  }));

  it('keeps the arena visible for a final strike before showing the result', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, winner: 1 };
    lastStrike = { sequence: 1, attacker: 1, power: 40, parry: 0 };
    publish();
    tick();
    fixture.detectChanges();
    expect(element.querySelector('.arena')).not.toBeNull();
    expect(element.querySelector('.lightning')).not.toBeNull();
    tick(STRIKE_EFFECT_MS);
    fixture.detectChanges();
    expect(element.querySelector('.result')?.textContent).toContain('You win!');
    end();
  }));

  it('saves the score the server awarded once and announces the new league', fakeAsync(() => {
    const { fixture, element } = open();

    state = { ...state, winner: 1 };
    publish();
    publish();
    tick();
    fixture.detectChanges();

    expect(duelStates.saveScore).toHaveBeenCalledOnceWith('a', 2550);
    expect(element.textContent).toContain('You win!');
    expect(element.textContent).toContain('+100 league points');
    expect(alerts.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      message: 'You passed from Bronze to Silver.',
    }));
    end();
  }));

  it('asks the server to count leaving an unfinished duel as a loss', fakeAsync(() => {
    const { fixture } = open();

    fixture.componentInstance.ionViewWillLeave();
    tick();

    expect(duelStates.act).toHaveBeenCalledWith({ action: 'leave', matchId: 'match' });
    expect(duelStates.saveScore).toHaveBeenCalledOnceWith('a', 2400);
    end();
  }));

  it('keeps reporting it is here and lets an undelivered answer be sent again', fakeAsync(() => {
    const { fixture, element, press } = open();
    tick(VERSUS_DURATION_MS);
    fixture.detectChanges();
    duelStates.act.calls.reset();
    tick(HEARTBEAT_MS - VERSUS_DURATION_MS);
    expect(duelStates.act).toHaveBeenCalledOnceWith({ action: 'ping', matchId: 'match' });

    duelStates.act.and.rejectWith(new Error('offline'));
    spyOn(console, 'error');
    press('.option');
    expect(element.textContent).toContain('Could not reach the duel');
    expect(element.querySelector<HTMLButtonElement>('.option')!.disabled).toBeFalse();
    end();
  }));
});
