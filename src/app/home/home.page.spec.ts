import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController, ModalController } from '@ionic/angular';
import { Timestamp } from 'firebase/firestore';
import { BehaviorSubject, of } from 'rxjs';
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
    authService = jasmine.createSpyObj<AuthService>('AuthService', ['getUserProfileFromLocal']);
    firebaseService = jasmine.createSpyObj<FirebaseService>('FirebaseService', [
      'getCurrentSeason', 'getFutureSeasons',
    ]);

    TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        { provide: AuthService, useValue: { ...authService, guestUserSubject: userUpdates } },
        { provide: FirebaseService, useValue: firebaseService },
        { provide: DataService, useValue: { getLevel: () => ({ level: 0 }) } },
        { provide: Router, useValue: {} },
        { provide: AlertController, useValue: {} },
        { provide: ModalController, useValue: {} },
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
});
