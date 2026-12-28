import { fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { AdMobWeb } from '@capacitor-community/admob/dist/esm/web';
import { RewardAdPluginEvents } from '@capacitor-community/admob';
import { ModalController } from '@ionic/angular';
import { AuthService } from '../../services/auth.service';
import { DataService } from '../../services/data.service';
import { FirebaseService, UserData } from '../../services/firebase.service';
import { HeroSleepComponent } from './hero-sleep.component';
import { environment } from '../../../environments/environment';

describe('HeroSleepComponent', () => {
  let component: HeroSleepComponent;
  let authService: jasmine.SpyObj<AuthService>;
  let firebaseService: jasmine.SpyObj<FirebaseService>;
  let dataService: jasmine.SpyObj<DataService>;
  let modalController: jasmine.SpyObj<ModalController>;
  let events: Record<string, () => void>;
  let storage: Map<string, string>;
  let profile: UserData;
  let prepareAd: jasmine.Spy;
  let showAd: jasmine.Spy;
  let removeListener: jasmine.Spy;

  beforeEach(() => {
    profile = { uid: 'user' } as UserData;
    storage = new Map();
    events = {};
    spyOn(localStorage, 'getItem').and.callFake((key) => storage.get(key) ?? null);
    spyOn(localStorage, 'setItem').and.callFake((key, value) => { storage.set(key, value); });
    spyOn(localStorage, 'removeItem').and.callFake((key) => { storage.delete(key); });
    prepareAd = spyOn(AdMobWeb.prototype, 'prepareRewardVideoAd').and.resolveTo({ adUnitId: 'test' });
    showAd = spyOn(AdMobWeb.prototype, 'showRewardVideoAd').and.returnValue(new Promise(() => {}));
    removeListener = jasmine.createSpy('remove').and.resolveTo();
    spyOn(AdMobWeb.prototype, 'addListener').and.callFake(async (event, listener) => {
      events[event] = () => listener(undefined);
      return { remove: removeListener };
    });
    authService = jasmine.createSpyObj<AuthService>('AuthService', [
      'getUserProfileFromLocal', 'isGuest', 'saveUserProfileInLocal',
    ]);
    authService.getUserProfileFromLocal.and.callFake(() => profile);
    authService.isGuest.and.returnValue(true);
    authService.saveUserProfileInLocal.and.callFake((user) => {
      profile = user;
      return user;
    });
    firebaseService = jasmine.createSpyObj<FirebaseService>('FirebaseService', ['claimHeroSleep']);
    dataService = jasmine.createSpyObj<DataService>('DataService', ['restoreHealth']);
    modalController = jasmine.createSpyObj<ModalController>('ModalController', ['dismiss']);
    modalController.dismiss.and.resolveTo(true);

    TestBed.configureTestingModule({
      imports: [HeroSleepComponent],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: FirebaseService, useValue: firebaseService },
        { provide: DataService, useValue: dataService },
        { provide: ModalController, useValue: modalController },
      ],
    });
    component = TestBed.createComponent(HeroSleepComponent).componentInstance;
  });

  it('restores health only after the rewarded ad is earned and dismissed', fakeAsync(() => {
    profile.adsRemoved = true;
    profile.adFreeUntil = Date.now() + 60000;
    component.sleep();
    flushMicrotasks();
    expect(prepareAd).toHaveBeenCalledTimes(1);
    expect(showAd).toHaveBeenCalledTimes(1);
    events[RewardAdPluginEvents.Rewarded]();
    expect(dataService.restoreHealth).not.toHaveBeenCalled();
    events[RewardAdPluginEvents.Dismissed]();
    flushMicrotasks();

    expect(dataService.restoreHealth).toHaveBeenCalledOnceWith(100);
    expect(profile.lastHeroSleepDay).toBeDefined();
    expect(modalController.dismiss).toHaveBeenCalledOnceWith({ restored: true });
    expect(removeListener).toHaveBeenCalledTimes(3);

    component.sleep();
    flushMicrotasks();
    expect(showAd).toHaveBeenCalledTimes(1);
    expect(component.error).toContain('already slept today');
  }));

  it('does not restore health or use the daily reward when the ad is closed early', fakeAsync(() => {
    component.sleep();
    flushMicrotasks();
    events[RewardAdPluginEvents.Dismissed]();
    flushMicrotasks();

    expect(dataService.restoreHealth).not.toHaveBeenCalled();
    expect(profile.lastHeroSleepDay).toBeUndefined();
    expect(component.error).toContain('Finish the ad');
    expect(component.canClose).toBeTrue();
  }));

  it('reports ad load failures without using the reward', fakeAsync(() => {
    prepareAd.and.rejectWith(new Error('unavailable'));
    spyOn(console, 'error');
    component.sleep();
    flushMicrotasks();
    expect(showAd).not.toHaveBeenCalled();
    expect(dataService.restoreHealth).not.toHaveBeenCalled();
    expect(component.error).toContain('unavailable');
  }));

  it('explains when the rewarded ad unit is not configured', fakeAsync(() => {
    const adId = environment.admob.androidRewardedAdUnitId;
    environment.admob.androidRewardedAdUnitId = '';
    try {
      component.sleep();
      flushMicrotasks();
      expect(prepareAd).not.toHaveBeenCalled();
      expect(component.error).toContain('not configured');
      expect(dataService.restoreHealth).not.toHaveBeenCalled();
    } finally {
      environment.admob.androidRewardedAdUnitId = adId;
    }
  }));

  it('retries a failed account save without showing another ad', fakeAsync(() => {
    authService.isGuest.and.returnValue(false);
    firebaseService.claimHeroSleep.and.rejectWith(new Error('offline'));
    spyOn(console, 'error');
    component.sleep();
    flushMicrotasks();
    events[RewardAdPluginEvents.Rewarded]();
    events[RewardAdPluginEvents.Dismissed]();
    flushMicrotasks();
    expect(dataService.restoreHealth).not.toHaveBeenCalled();
    expect(component.error).toContain('could not be saved');
    expect(component.canClose).toBeTrue();

    firebaseService.claimHeroSleep.and.resolveTo(true);
    component = TestBed.createComponent(HeroSleepComponent).componentInstance;
    component.sleep();
    flushMicrotasks();
    expect(showAd).toHaveBeenCalledTimes(1);
    expect(dataService.restoreHealth).toHaveBeenCalledOnceWith(100);
    expect(firebaseService.claimHeroSleep).toHaveBeenCalledTimes(2);
    expect(firebaseService.claimHeroSleep.calls.argsFor(0)[2])
      .toBe(firebaseService.claimHeroSleep.calls.argsFor(1)[2]);
  }));

  it('does not restore health if the account has already used the daily reward', fakeAsync(() => {
    authService.isGuest.and.returnValue(false);
    firebaseService.claimHeroSleep.and.resolveTo(false);
    component.sleep();
    flushMicrotasks();
    events[RewardAdPluginEvents.Rewarded]();
    events[RewardAdPluginEvents.Dismissed]();
    flushMicrotasks();
    expect(dataService.restoreHealth).not.toHaveBeenCalled();
    expect(component.error).toContain('already slept today');
    expect(storage.has('TriviaAppPendingHeroSleepReward')).toBeFalse();
  }));

  it('allows the reward on the next local calendar day', fakeAsync(() => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    profile.lastHeroSleepDay = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    component.sleep();
    flushMicrotasks();
    expect(showAd).toHaveBeenCalledTimes(1);
    events[RewardAdPluginEvents.Dismissed]();
    flushMicrotasks();
  }));

  it('shows the instructions and sleep button in the modal', () => {
    const fixture = TestBed.createComponent(HeroSleepComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('restore health to 100%');
    expect(fixture.nativeElement.textContent).toContain('once a day');
    expect(fixture.nativeElement.querySelector('button.blue').textContent)
      .toContain('Put hero to sleep');
  });
});
