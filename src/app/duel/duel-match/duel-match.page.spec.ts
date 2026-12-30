import { signal } from '@angular/core';
import { TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular';
import { Subject } from 'rxjs';
import { DataService } from '../../services/data.service';
import { DuelMatchmakingService } from '../duel-matchmaking.service';
import { DuelStateService, SharedDuel } from '../duel-state.service';
import { DuelMatch, DuelState, newDuel } from '../duel.model';
import { ANSWER_FEEDBACK_MS, DuelMatchPage, VERSUS_DURATION_MS } from './duel-match.page';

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
  let duelStates: jasmine.SpyObj<DuelStateService>;
  let alerts: jasmine.SpyObj<AlertController>;

  function open() {
    shared = new Subject<SharedDuel>();
    state = newDuel();
    duelStates = jasmine.createSpyObj<DuelStateService>('DuelStateService', ['watch', 'update', 'addScore']);
    duelStates.watch.and.returnValue(shared);
    duelStates.update.and.callFake(async (_, move) => {
      state = move(state);
      shared.next({ players, state });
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
