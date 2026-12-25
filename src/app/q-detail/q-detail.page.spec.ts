import { signal } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Timestamp } from 'firebase/firestore';
import { QuestionInterface } from '../interfaces/chapter-interface';
import { AuthService } from '../services/auth.service';
import { DataService } from '../services/data.service';
import { FirebaseService } from '../services/firebase.service';
import { SoundService } from '../services/sound.service';
import { QDetailPage } from './q-detail.page';

describe('QDetailPage', () => {
  let component: QDetailPage;
  let fixture: ComponentFixture<QDetailPage>;
  let question: QuestionInterface;
  let dataService: jasmine.SpyObj<DataService>;

  beforeEach(() => {
    dataService = jasmine.createSpyObj<DataService>('DataService', [
      'getAppSettings', 'lifeCounterRunning', 'getQuestionsByIdFromJsonFile', 'loseHealth',
    ]);
    dataService.getAppSettings.and.returnValue({
      sound: false, notification: false, fontSize: 'small',
    });
    dataService.getQuestionsByIdFromJsonFile.and.resolveTo(undefined);
    const authService = jasmine.createSpyObj<AuthService>('AuthService', ['getUserProfileFromLocal']);
    authService.getUserProfileFromLocal.and.returnValue(undefined);
    TestBed.configureTestingModule({
      imports: [QDetailPage],
      providers: [
        { provide: DataService, useValue: { ...dataService, currentPowerProgress: signal(0) } },
        { provide: AuthService, useValue: authService },
        { provide: FirebaseService, useValue: {} },
        { provide: SoundService, useValue: jasmine.createSpyObj<SoundService>('SoundService', ['play', 'stop']) },
        { provide: Router, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { params: {} } } },
      ],
    });
    fixture = TestBed.createComponent(QDetailPage);
    component = fixture.componentInstance;
    component.currentUser = {
      uid: 'user',
      displayName: null,
      email: null,
      emailVerified: false,
      phoneNumber: null,
      providerId: null,
      photoURL: null,
      country: '',
      country_code: '',
      exp: 0,
      level: 0,
      timeBonus: 0,
      lastActive: Timestamp.now(),
      skill: '',
      adsRemoved: false,
      totalGoldCoins: 0,
      isJourneyStarted: false,
      lives: 3,
    };
    question = {
      question: 'Campaign question',
      noneQuestion: 'Original question',
      adQuestion: 'Ad question',
      goldQuestion: 'Gold question',
      nonePts: 10,
      adPts: 20,
      goldPts: 30,
      answers: {
        options: [{ label: 'Campaign answer', correct: true }],
        noneOptions: [{ label: 'Original answer', correct: true }],
        adOptions: [{ label: 'Ad answer', correct: true }],
        goldOptions: [{ label: 'Gold answer', correct: true }],
      },
      date: Timestamp.now(),
      id: 1,
      category: '',
      top: '',
      left: '',
      level: 0,
      answtype: '',
      format: '',
      pts: 40,
    };
  });

  it('displays the campaign question and passes its answers to the handler', () => {
    component.questionInfo = question;
    const handler = spyOn(component, 'onAnswerChosen');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.question').textContent).toContain('Campaign question');
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.textContent).toContain('Campaign answer');
    button.click();
    expect(handler).toHaveBeenCalledWith(
      jasmine.any(MouseEvent), question.answers.options![0], 40, question.answers.options!, 'campaign'
    );
  });

  it('shows an error when answer options are missing', () => {
    question.answers.options = undefined;
    component.questionInfo = question;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Answer options are unavailable');
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
  });

  it('applies wrong-answer damage through the recovery-aware health update', fakeAsync(() => {
    question.answers.options = [{ label: 'Wrong answer', correct: false }];
    component.questionInfo = question;
    spyOn(component, 'saveRiverQuestionState');
    fixture.detectChanges();
    component.isRiverQuestion = true;

    fixture.nativeElement.querySelector('button').click();
    tick(2000);
    expect(dataService.loseHealth).toHaveBeenCalledOnceWith(40);
  }));

  for (const [type, text, answer, points] of [
    ['none', 'Original question', 'Original answer', 10],
    ['ad', 'Ad question', 'Ad answer', 20],
    ['gold', 'Gold question', 'Gold answer', 30],
  ] as const) {
    it(`displays the ${type} river question and awards its points`, () => {
      spyOn(localStorage, 'getItem').and.returnValue(type === 'none' ? null : type);
      component.riverQuestionInfo = question;
      const handler = spyOn(component, 'onAnswerChosen');
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.question').textContent).toContain(text);
      const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
      expect(button.textContent).toContain(answer);
      button.click();
      expect(handler.calls.mostRecent().args[2]).toBe(points);
      expect(handler.calls.mostRecent().args[4]).toBe('river');
    });
  }
});
