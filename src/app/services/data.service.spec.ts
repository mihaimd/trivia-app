import { HttpClient } from '@angular/common/http';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { AuthService } from './auth.service';
import { DataService } from './data.service';
import { AppConstants } from '../shared/constants/app-constants';

describe('DataService health recovery', () => {
  let storage: Map<string, string>;
  let nextFrame: FrameRequestCallback;

  beforeEach(() => {
    storage = new Map();
    spyOn(localStorage, 'getItem').and.callFake((key) => storage.get(key) ?? null);
    spyOn(localStorage, 'setItem').and.callFake((key, value) => { storage.set(key, value); });
    spyOn(localStorage, 'removeItem').and.callFake((key) => { storage.delete(key); });
    spyOn(window, 'requestAnimationFrame').and.callFake((callback) => {
      nextFrame = callback;
      return 1;
    });

    spyOn(window, 'cancelAnimationFrame');
    TestBed.configureTestingModule({
      providers: [
        DataService,
        { provide: HttpClient, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: ModalController, useValue: {} },
      ],
    });
  });

  it('keeps strike healing and shortens the running recovery timer', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(40);
    service.startCountdown(60 * 120);
    tick(12000);
    nextFrame(0);
    expect(service.currentLifeProgress()).toBeCloseTo(40.1, 5);

    service.restoreHealth(20);
    expect(service.currentLifeProgress()).toBeCloseTo(60.1, 5);
    expect(service.time()).toBe(4788);
    tick(1000);
    nextFrame(0);
    expect(service.currentLifeProgress()).toBeCloseTo(60.1 + 1 / 120, 5);
    expect(service.time()).toBe(4787);
    service.stopCounter();
  }));

  it('stops recovery at full health when a strike fills the bar', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(85);
    service.startCountdown(15 * 120);

    service.restoreHealth(20);
    expect(service.currentLifeProgress()).toBe(100);
    expect(service.lifeCounterRunning()).toBeFalse();
    expect(service.time()).toBe(0);
    expect(storage.has('endTime')).toBeFalse();
  }));

  it('fully restores depleted health and stops recovery for the sleep reward', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(0);
    service.startCountdown(100 * 120);
    service.restoreHealth(100);

    expect(service.currentLifeProgress()).toBe(100);
    expect(service.lifeCounterRunning()).toBeFalse();
    expect(storage.get('savedLifeProgress')).toBe('100');
    expect(storage.has('endTime')).toBeFalse();
  }));

  it('keeps damage and extends an active recovery timer', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(60);
    service.startCountdown(40 * 120);
    tick(12000);
    nextFrame(0);

    service.loseHealth(20);
    expect(service.currentLifeProgress()).toBeCloseTo(40.1, 5);
    expect(service.time()).toBe(7188);
    tick(1000);
    nextFrame(0);
    expect(service.currentLifeProgress()).toBeCloseTo(40.1 + 1 / 120, 5);
    expect(service.time()).toBe(7187);

    service.loseHealth(10);
    expect(service.currentLifeProgress()).toBeCloseTo(30.1 + 1 / 120, 5);
    expect(service.time()).toBe(8387);
    storage.set('savedLifeProgress', '60');
    const resumed = TestBed.runInInjectionContext(() => new DataService());
    expect(resumed.currentLifeProgress()).toBeCloseTo(30.1 + 1 / 120, 5);
    expect(resumed.time()).toBe(8387);
    resumed.stopCounter();
  }));

  it('does not drop health below zero when damage exceeds it', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(10);
    service.startCountdown(90 * 120);

    service.loseHealth(20);
    expect(service.currentLifeProgress()).toBe(0);
    expect(service.time()).toBe(100 * 120);
    tick(1000);
    nextFrame(0);
    expect(service.currentLifeProgress()).toBeCloseTo(1 / 120, 5);
    service.stopCounter();
  }));

  it('schedules recovery from the damaged value when no counter is running', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(60);
    service.loseHealth(20);
    TestBed.tick();

    expect(service.currentLifeProgress()).toBe(40);
    expect(service.lifeCounterRunning()).toBeFalse();
    tick(10000);
    expect(service.time()).toBe(60 * 120);
    expect(service.currentLifeProgress()).toBe(40);
    service.stopCounter();
  }));

  it('restores health without starting recovery before the cooldown', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(40);
    service.restoreHealth(20);
    TestBed.tick();

    expect(service.currentLifeProgress()).toBe(60);
    expect(service.lifeCounterRunning()).toBeFalse();
    expect(storage.has('endTime')).toBeFalse();
    tick(10000);
    expect(service.lifeCounterRunning()).toBeTrue();
    expect(service.time()).toBe(40 * 120);
    expect(service.currentLifeProgress()).toBe(60);
    service.stopCounter();
  }));

  it('resumes recovery from the updated end time after reopening', fakeAsync(() => {
    const service = TestBed.inject(DataService);
    service.currentLifeProgress.set(30);
    service.startCountdown(70 * 120);
    service.restoreHealth(40);
    storage.set('savedLifeProgress', '30');
    tick(60000);

    const resumed = TestBed.runInInjectionContext(() => new DataService());
    expect(resumed.lifeCounterRunning()).toBeTrue();
    expect(resumed.currentLifeProgress()).toBeCloseTo(70.5, 5);
    expect(resumed.time()).toBe(3540);
    resumed.stopCounter();
  }));

  it('restores full health if recovery completed while the app was closed', fakeAsync(() => {
    storage.set('savedLifeProgress', '0');
    storage.set('endTime', String(Date.now() - 1000));

    const service = TestBed.inject(DataService);
    expect(service.currentLifeProgress()).toBe(100);
    expect(service.lifeCounterRunning()).toBeFalse();
    expect(storage.has('endTime')).toBeFalse();
  }));
});

describe('DataService ad-free period', () => {
  let service: DataService;
  let profile: { adsRemoved: boolean; adFreeUntil?: number };

  beforeEach(() => {
    profile = { adsRemoved: false, adFreeUntil: Date.now() + 60000 };
    TestBed.configureTestingModule({
      providers: [
        DataService,
        { provide: HttpClient, useValue: {} },
        { provide: AuthService, useValue: { getUserProfileFromLocal: () => profile } },
        { provide: ModalController, useValue: {} },
      ],
    });
    spyOn(localStorage, 'getItem').and.returnValue(null);
    spyOn(localStorage, 'setItem');
    service = TestBed.inject(DataService);
    spyOn(service, 'getAppPlayerDataFromLocal').and.returnValue({
      completedCampaigns: [], completedCampaignsIds: [1],
    });
    spyOn(service, 'getCompletedRiverQuestionsFromLocal').and.returnValue({
      questionIds: [1, 2, 3], questions: [],
    });
  });

  it('suppresses automatic ads until expiry without consuming the ad schedule', () => {
    expect(service.canShowAds(AppConstants.SOLO)).toBeFalse();
    expect(service.canShowAds(AppConstants.CHALLENGE)).toBeFalse();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    profile.adFreeUntil = Date.now();
    expect(service.canShowAds(AppConstants.SOLO)).toBeTrue();
    expect(service.canShowAds(AppConstants.CHALLENGE)).toBeTrue();
  });

  it('preserves permanent ad removal after the temporary period expires', () => {
    profile.adsRemoved = true;
    profile.adFreeUntil = Date.now() - 1;
    expect(service.canShowAds(AppConstants.SOLO)).toBeFalse();
  });
});
