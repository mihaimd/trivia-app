import { signal } from '@angular/core';
import { TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { Subject } from 'rxjs';
import { DataService } from '../../services/data.service';
import { DuelMatchmakingService } from '../duel-matchmaking.service';
import { DuelStateService, DuelStrike, SharedDuel } from '../duel-state.service';
import { DuelMatch, DuelState, newDuel } from '../duel.model';
import {
  ANSWER_FEEDBACK_MS,
  DuelMatchPage,
  PARRY_DURATION_MS,
  STRIKE_EFFECT_MS,
  VERSUS_DURATION_MS,
} from './duel-match.page';

describe('DuelMatchPage', () => {
  const match: DuelMatch = {
    id: 'match',
    self: { uid: 'a', name: 'Alice', score: 0 },
    opponent: { uid: 'b', name: 'Bob', score: 10 },
  };
  // Alice is the second player in the shared document.
  const players = [match.opponent, match.self];
  const question = (text: string) => ({
    question: text,
    answers: { options: [{ label: 'Yes', correct: true }, { label: 'No', correct: false }] },
  });

  let shared: Subject<SharedDuel>;
  let state: DuelState;
  let lastStrike: DuelStrike | undefined;
  let duelStates: jasmine.SpyObj<DuelStateService>;
  let alerts: jasmine.SpyObj<AlertController>;

  function open() {
    shared = new Subject<SharedDuel>();
    state = newDuel();
    lastStrike = undefined;
    duelStates = jasmine.createSpyObj<DuelStateService>('DuelStateService', ['watch', 'update', 'addScore']);
    duelStates.watch.and.returnValue(shared);
    duelStates.update.and.callFake(async (_, move, attacker) => {
      const next = move(state);
      if (next !== state && attacker !== undefined) {
        lastStrike = {
          sequence: (lastStrike?.sequence ?? 0) + 1,
          attacker,
          power: state.fighters[attacker].power,
          parry: state.fighters[attacker === 0 ? 1 : 0].parry,
        };
      }
      state = next;
      shared.next({ players, state, lastStrike });
      return state;
    });
    duelStates.addScore.and.resolveTo({ before: 2450, after: 2550 });
    alerts = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    alerts.create.and.resolveTo({ present: () => Promise.resolve() } as HTMLIonAlertElement);

    TestBed.configureTestingModule({
      providers: [
        { provide: DuelMatchmakingService, useValue: { match: signal(match) } },
        { provide: DuelStateService, useValue: duelStates },
        {
          provide: DataService,
          useValue: { getQuestionsByCampaignIdFromJsonFile: async () => [question('A?'), question('B?')] },
        },
        { provide: AlertController, useValue: alerts },
        { provide: Router, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(DuelMatchPage);
    const element: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.ionViewWillEnter();
    shared.next({ players, state });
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
    flush();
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
    shared.next({ players, state: { ...state } });
    fixture.detectChanges();
    expect(powerBars()[1].classList.contains('critical')).toBeTrue();

    tick(ANSWER_FEEDBACK_MS);
    fixture.detectChanges();
    press('.option:nth-child(2)');
    expect(bars()).toEqual(['100', '0', '100', '40']);
    expect(powerBars()[0].classList.contains('critical')).toBeFalse();
    expect(powerBars()[1].classList.contains('critical')).toBeTrue();
    flush();
  }));

  it('pulses a health bar once it drops to 20%', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, fighters: [{ ...state.fighters[0], hp: 25 }, { ...state.fighters[1], hp: 20 }] };
    shared.next({ players, state });
    fixture.detectChanges();

    // Alice is the second player in the shared document, so she is shown first with 20%.
    const [own, opponent] = Array.from(element.querySelectorAll('.filling.gradient'));
    expect(getComputedStyle(own).animationName).toBe('pulse');
    expect(opponent.classList.contains('critical')).toBeFalse();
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
      shared.next({ players, state });
      fixture.detectChanges();
      const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>('.strike'));
      expect(buttons.map((button) => button.textContent?.trim())).toEqual([label, label]);
      expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
        `Alice ${label}`, `Bob ${label}`,
      ]);
      expect(buttons[0].disabled).toBe(power < 40);
      expect(buttons[1].disabled).toBeTrue();
    }
  }));

  it('shows each successful strike for one second in the attacker direction', fakeAsync(() => {
    const { fixture, element, press } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, fighters: [{ ...state.fighters[0] }, { ...state.fighters[1], power: 40 }] };
    shared.next({ players, state });
    fixture.detectChanges();

    press('.strike');
    let lightning = element.querySelector<HTMLImageElement>('.lightning');
    expect(lightning).not.toBeNull();
    expect(lightning?.getAttribute('src')).toBe('assets/img/lightning_shoot_left_to_right_once.webp?strike=1');
    expect(lightning?.classList.contains('from-opponent')).toBeFalse();
    expect(state.fighters[1].power).toBe(0);
    const portraits = () => Array.from(element.querySelectorAll<HTMLImageElement>('.fighter .portrait'));
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([false, true]);
    expect(getComputedStyle(portraits()[1]).filter).toContain('rgb(255, 0, 0)');

    tick(STRIKE_EFFECT_MS - 1);
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).not.toBeNull();
    tick(1);
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).toBeNull();
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([false, false]);

    shared.next({ players, state, lastStrike });
    fixture.detectChanges();
    expect(element.querySelector('.lightning')).toBeNull();

    lastStrike = { sequence: 2, attacker: 0, power: 40, parry: 0 };
    shared.next({ players, state, lastStrike });
    fixture.detectChanges();
    lightning = element.querySelector<HTMLImageElement>('.lightning');
    expect(lightning?.classList.contains('from-opponent')).toBeTrue();
    expect(lightning?.getAttribute('src')).toContain('strike=2');
    expect(portraits().map((portrait) => portrait.classList.contains('taking-damage'))).toEqual([true, false]);

    tick(STRIKE_EFFECT_MS / 2);
    lastStrike = { sequence: 3, attacker: 1, power: 40, parry: 0 };
    shared.next({ players, state, lastStrike });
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
  }));

  it('spends power on a parry that lasts five seconds', fakeAsync(() => {
    const { fixture, element, bars, press } = open();
    tick(VERSUS_DURATION_MS);
    state = { ...state, fighters: [state.fighters[0], { ...state.fighters[1], power: 20 }] };
    shared.next({ players, state });
    fixture.detectChanges();

    press('.parry');
    expect(state.fighters[1]).toEqual(jasmine.objectContaining({ power: 0, parry: 20 }));
    expect(bars()).toEqual(['100', '0', '100', '0']);
    expect(element.querySelector('.parry')?.classList.contains('active')).toBeTrue();

    tick(PARRY_DURATION_MS - 1);
    expect(state.fighters[1].parry).toBe(20);
    tick(1);
    fixture.detectChanges();
    expect(state.fighters[1].parry).toBe(0);
    expect(element.querySelector('.parry')?.classList.contains('active')).toBeFalse();
  }));

  it('shows a shield on a parrying target, and red only if damage got through', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    const red = () => element.querySelectorAll('.taking-damage').length;

    shared.next({ players, state, lastStrike: { sequence: 1, attacker: 0, power: 40, parry: 40 } });
    fixture.detectChanges();
    expect(element.querySelector('.shield')?.getAttribute('alt')).toBe('Alice parried');
    expect(red()).toBe(0);
    tick(STRIKE_EFFECT_MS);
    fixture.detectChanges();
    expect(element.querySelector('.shield')).toBeNull();

    shared.next({ players, state, lastStrike: { sequence: 2, attacker: 1, power: 60, parry: 20 } });
    fixture.detectChanges();
    expect(element.querySelector('.shield')?.getAttribute('alt')).toBe('Bob parried');
    expect(red()).toBe(1);
    tick(STRIKE_EFFECT_MS);
  }));

  it('keeps the arena visible for a final strike before showing the result', fakeAsync(() => {
    const { fixture, element } = open();
    tick(VERSUS_DURATION_MS);
    shared.next({
      players,
      state: { ...state, winner: 1 },
      lastStrike: { sequence: 1, attacker: 1, power: 40, parry: 0 },
    });
    tick();
    fixture.detectChanges();
    expect(element.querySelector('.arena')).not.toBeNull();
    expect(element.querySelector('.lightning')).not.toBeNull();
    tick(STRIKE_EFFECT_MS);
    fixture.detectChanges();
    expect(element.querySelector('.result')?.textContent).toContain('You win!');
  }));

  it('awards the win once and announces the new league', fakeAsync(() => {
    const { fixture, element } = open();

    const won: DuelState = { ...state, winner: 1 };
    shared.next({ players, state: won });
    shared.next({ players, state: won });
    tick();
    fixture.detectChanges();

    expect(duelStates.addScore).toHaveBeenCalledOnceWith('a', 100);
    expect(element.textContent).toContain('You win!');
    expect(alerts.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      message: 'You passed from Bronze to Silver.',
    }));
    flush();
    discardPeriodicTasks();
  }));

  it('counts leaving an unfinished duel as a loss', fakeAsync(() => {
    const { fixture } = open();

    fixture.componentInstance.ionViewWillLeave();
    tick();

    expect(state.winner).toBe(0);
    expect(duelStates.addScore).toHaveBeenCalledOnceWith('a', -50);
  }));
});
