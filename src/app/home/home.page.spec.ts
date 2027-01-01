import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController, ModalController } from '@ionic/angular';
import { Timestamp } from 'firebase/firestore';
import { BehaviorSubject, of } from 'rxjs';
import { DuelStateService } from '../duel/duel-state.service';
import { MySeasons, Seasons } from '../interfaces/chapter-interface';
import { AuthService } from '../services/auth.service';
import { DataService } from '../services/data.service';
import { FirebaseService, UserData } from '../services/firebase.service';
import { AvatarComponent } from '../shared/avatar/avatar.component';
import { HeaderComponent } from '../shared/header/header.component';
import { ProgressBarComponent } from '../shared/progress-bar/progress-bar.component';
import { HomePage } from './home.page';

@Component({ selector: 'app-avatar', template: '' })
class AvatarStubComponent {
  @Input() currentUser: UserData | undefined;
  @Input() canUpload = false;
}

@Component({ selector: 'app-header', template: '' })
class HeaderStubComponent {
  @Input() menuButton = false;
}

@Component({ selector: 'app-progress-bar', template: '' })
class ProgressBarStubComponent {
  @Input() barClass = '';
  @Input() barText = '';
}

describe('HomePage season status', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;
  let userUpdates: BehaviorSubject<UserData | null>;
  let authService: jasmine.SpyObj<AuthService>;
  let firebaseService: jasmine.SpyObj<FirebaseService>;
  let alertController: jasmine.SpyObj<AlertController>;
  let confirmation: jasmine.SpyObj<HTMLIonAlertElement>;
  let notification: jasmine.SpyObj<HTMLIonAlertElement>;

  const season = (id: string): Seasons => ({
    id,
    startDate: Timestamp.now(),
    endDate: Timestamp.now(),
    totalQuestions: 480,
    dailyQuestions: 4,
    active: true,
  });
  const entry = (id: string, enrolled?: boolean): MySeasons => ({
    id, enrolled, startDate: Date.now(), score: 0, timeBonus: 0,
  });
  const user = (mySeasons?: MySeasons[]): UserData => ({
    uid: 'user',
    displayName: 'Player',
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
    mySeasons,
  });

  beforeEach(() => {
    userUpdates = new BehaviorSubject<UserData | null>(null);
    authService = jasmine.createSpyObj<AuthService>('AuthService', [
      'getUserProfileFromLocal', 'isGuest', 'saveUserProfileInLocal',
    ]);
    firebaseService = jasmine.createSpyObj<FirebaseService>('FirebaseService', [
      'getCurrentSeason', 'getFutureSeasons', 'purchaseAdFree',
    ]);
    alertController = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    confirmation = jasmine.createSpyObj<HTMLIonAlertElement>('confirmation', ['present', 'onDidDismiss']);
    notification = jasmine.createSpyObj<HTMLIonAlertElement>('notification', ['present']);
    confirmation.present.and.resolveTo();
    notification.present.and.resolveTo();
    alertController.create.and.returnValues(Promise.resolve(confirmation), Promise.resolve(notification));

    TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        { provide: AuthService, useValue: { ...authService, guestUserSubject: userUpdates } },
        { provide: FirebaseService, useValue: firebaseService },
        { provide: DataService, useValue: { getLevel: () => ({ level: 0 }) } },
        { provide: Router, useValue: {} },
        { provide: AlertController, useValue: alertController },
        { provide: ModalController, useValue: {} },
        { provide: DuelStateService, useValue: { syncScore: () => Promise.resolve() } },
      ],
    }).overrideComponent(HomePage, {
      remove: { imports: [AvatarComponent, HeaderComponent, ProgressBarComponent] },
      add: { imports: [AvatarStubComponent, HeaderStubComponent, ProgressBarStubComponent] },
    });
    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
  });

  it('only considers an explicitly enrolled entry for the upcoming season', () => {
    component.nextSeason = season('next');
    component.currentUser = user([entry('old', true), entry('next', false)]);
    expect(component.isEnrolledInFutureSeason()).toBeFalse();

    component.currentUser.mySeasons = [entry('next')];
    expect(component.isEnrolledInFutureSeason()).toBeFalse();
    component.currentUser.mySeasons = [entry('next', true)];
    expect(component.isEnrolledInFutureSeason()).toBeTrue();
    component.nextSeason = undefined;
    expect(component.isEnrolledInFutureSeason()).toBeFalse();
    component.currentUser = undefined;
    expect(component.isEnrolledInFutureSeason()).toBeFalse();
  });

  it('shows progress for a matching current season even without enrollment', () => {
    component.currentSeason = season('current');
    component.currentUser = user([entry('current', false)]);
    fixture.detectChanges();

    const challenge = fixture.nativeElement.querySelector('.dashedBorder');
    expect(component.hasStartedCurrentSeason()).toBeTrue();
    expect(challenge?.textContent).toContain('Trivia Challenge Progress');

    component.currentUser.mySeasons = [entry('current')];
    expect(component.hasStartedCurrentSeason()).toBeTrue();
    component.currentUser.mySeasons = [entry('old', true)];
    component.currentUser.isChallengeStart = true;
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(component.hasStartedCurrentSeason()).toBeFalse();
    expect(fixture.nativeElement.textContent).not.toContain('Trivia Challenge Progress');
    expect(fixture.nativeElement.querySelector('.dashedBorder')).toBeNull();
    component.currentSeason = undefined;
    expect(component.hasStartedCurrentSeason()).toBeFalse();
    component.currentUser = undefined;
    expect(component.hasStartedCurrentSeason()).toBeFalse();
  });

  it('shows duel league progress only after a score is saved, including a zero score', () => {
    component.currentUser = user();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-label$="league progress"]')).toBeNull();

    userUpdates.next({ ...user(), duelScore: 3750 });
    fixture.detectChanges();
    const progress: HTMLElement = fixture.nativeElement.querySelector('[aria-label="Silver league progress"]');
    expect(progress.closest('.dashedBorder')?.textContent).toContain('Silver League');
    expect(progress.textContent).toContain('3750/5000');
    expect(progress.getAttribute('aria-valuenow')).toBe('50');
    expect((progress.querySelector('.filling') as HTMLElement).style.width).toBe('50%');

    userUpdates.next({ ...user(), duelScore: 0 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-label="Bronze league progress"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('0/2500');
  });

  it('uses the upcoming enrollment season and reflects profile updates from synchronization', async () => {
    authService.getUserProfileFromLocal.and.returnValue(user());
    firebaseService.getCurrentSeason.and.resolveTo(season('current'));
    firebaseService.getFutureSeasons.and.returnValue(of(season('next')));
    spyOn(component, 'initHomePage');

    await component.ionViewWillEnter();
    expect(component.hasStartedCurrentSeason()).toBeFalse();
    expect(component.isEnrolledInFutureSeason()).toBeFalse();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Trivia Challenge Progress');

    userUpdates.next(user([entry('current', false), entry('next', true)]));
    fixture.detectChanges();
    expect(component.hasStartedCurrentSeason()).toBeTrue();
    expect(component.isEnrolledInFutureSeason()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Trivia Challenge Progress');
  });

  it('charges a guest once and activates a calendar month of ad-free use', async () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date('2027-01-31T12:34:56Z'));
    try {
      const profile = user();
      profile.totalGoldCoins = 30;
      authService.getUserProfileFromLocal.and.returnValue(profile);
      authService.isGuest.and.returnValue(true);
      confirmation.onDidDismiss.and.resolveTo({ role: 'confirm' });
      await component.offerAdFree();
      expect(profile.totalGoldCoins).toBe(10);
      expect(profile.adFreeUntil).toBe(Date.parse('2027-02-28T12:34:56Z'));
      expect(authService.saveUserProfileInLocal).toHaveBeenCalledOnceWith(profile);
      expect(firebaseService.purchaseAdFree).not.toHaveBeenCalled();
      expect(alertController.create.calls.first().args[0]).toEqual(jasmine.objectContaining({
        cssClass: 'river-alert',
        message: jasmine.stringMatching('20 gold coins'),
      }));
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('opens the offer when the badge button is clicked', () => {
    const offer = spyOn(component, 'offerAdFree').and.resolveTo();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.ad-free-button').click();
    expect(offer).toHaveBeenCalledOnceWith();
  });

  it('uses the atomic purchase result for a signed-in user', async () => {
    const profile = user();
    profile.totalGoldCoins = 50;
    authService.getUserProfileFromLocal.and.returnValue(profile);
    authService.isGuest.and.returnValue(false);
    firebaseService.purchaseAdFree.and.resolveTo({
      status: 'purchased', totalGoldCoins: 15, adFreeUntil: 2000000000000,
    });
    confirmation.onDidDismiss.and.resolveTo({ role: 'confirm' });
    await component.offerAdFree();
    expect(firebaseService.purchaseAdFree).toHaveBeenCalledOnceWith('user', jasmine.any(Number), jasmine.any(Number));
    expect(authService.saveUserProfileInLocal).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      totalGoldCoins: 15, adFreeUntil: 2000000000000,
    }));
  });

  for (const scenario of ['cancel', 'insufficient', 'already-active'] as const) {
    it(`does not charge a guest when ${scenario}`, async () => {
      const profile = user();
      profile.totalGoldCoins = scenario === 'insufficient' ? 19 : 30;
      if (scenario === 'already-active') profile.adFreeUntil = Date.now() + 60000;
      authService.getUserProfileFromLocal.and.returnValue(profile);
      authService.isGuest.and.returnValue(true);
      confirmation.onDidDismiss.and.resolveTo({ role: scenario === 'cancel' ? 'cancel' : 'confirm' });
      await component.offerAdFree();
      expect(authService.saveUserProfileInLocal).not.toHaveBeenCalled();
      expect(profile.totalGoldCoins).toBe(scenario === 'insufficient' ? 19 : 30);
      if (scenario !== 'cancel') {
        expect(alertController.create.calls.mostRecent().args[0]?.header)
          .toBe(scenario === 'insufficient' ? 'Not enough gold' : 'Already Ad-Free');
      }
    });
  }

  it('reports a failed signed-in purchase without changing local coins', async () => {
    const profile = user();
    profile.totalGoldCoins = 30;
    authService.getUserProfileFromLocal.and.returnValue(profile);
    authService.isGuest.and.returnValue(false);
    firebaseService.purchaseAdFree.and.rejectWith(new Error('offline'));
    confirmation.onDidDismiss.and.resolveTo({ role: 'confirm' });
    spyOn(console, 'error');
    await component.offerAdFree();
    expect(authService.saveUserProfileInLocal).not.toHaveBeenCalled();
    expect(profile.totalGoldCoins).toBe(30);
    expect(alertController.create.calls.mostRecent().args[0]?.header).toBe('Unable to purchase');
  });

  it('prevents a second purchase while the first confirmation is open', async () => {
    let dismiss = (_: { role: string }) => {};
    confirmation.onDidDismiss.and.returnValue(new Promise((resolve) => {
      dismiss = resolve;
    }));
    const firstOffer = component.offerAdFree();
    await component.offerAdFree();
    expect(alertController.create).toHaveBeenCalledTimes(1);
    dismiss({ role: 'cancel' });
    await firstOffer;
    expect(authService.saveUserProfileInLocal).not.toHaveBeenCalled();
  });
});
