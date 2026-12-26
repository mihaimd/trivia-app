import { Location } from '@angular/common';
import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, ModalController } from '@ionic/angular';
import { AuthService } from 'src/app/services/auth.service';
import { DataService } from 'src/app/services/data.service';
import { FirebaseService } from 'src/app/services/firebase.service';
import { AppConstants } from 'src/app/shared/constants/app-constants';
import { HeaderComponent } from 'src/app/shared/header/header.component';
import { ModalComponent } from 'src/app/shared/modal/modal.component';
import { ProgressBarComponent } from 'src/app/shared/progress-bar/progress-bar.component';
import { Campain0Page } from './campain0.page';

@Component({ selector: 'app-header', template: '' })
class HeaderStubComponent {
  @Input() menuButton = true;
}

@Component({ selector: 'app-progress-bar', template: '' })
class ProgressBarStubComponent {
  @Input() barWidth = '';
  @Input() barJustify = '';
  @Input() barClass = '';
  @Input() barText = '';
  @Output() progressBarClicked = new EventEmitter<string>();
}

describe('Campain0Page power hint', () => {
  let fixture: ComponentFixture<Campain0Page>;
  let alertController: jasmine.SpyObj<AlertController>;
  let restoreHealth: jasmine.Spy;
  let loseHealth: jasmine.Spy;
  let router: jasmine.SpyObj<Router>;
  let modalController: jasmine.SpyObj<ModalController>;
  let modal: jasmine.SpyObj<HTMLIonModalElement>;
  let routeParams: { starScreen?: string };
  let campaignQuestions: { id: number; pts: number }[];
  const power = signal(0);
  const correctAnswers = signal(0);
  const health = signal(100);

  beforeEach(() => {
    power.set(0);
    correctAnswers.set(0);
    health.set(100);
    routeParams = {};
    campaignQuestions = [];
    restoreHealth = jasmine.createSpy('restoreHealth');
    loseHealth = jasmine.createSpy('loseHealth');
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    modalController = jasmine.createSpyObj<ModalController>('ModalController', ['create']);
    modal = jasmine.createSpyObj<HTMLIonModalElement>('modal', ['present', 'onWillDismiss']);
    modal.present.and.resolveTo();
    modalController.create.and.resolveTo(modal);
    alertController = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    const alert = jasmine.createSpyObj<HTMLIonAlertElement>('alert', ['present']);
    alert.present.and.resolveTo();
    alertController.create.and.resolveTo(alert);
    TestBed.configureTestingModule({
      imports: [Campain0Page],
      providers: [
        {
          provide: DataService,
          useValue: {
            currentPowerProgress: power,
            currentLifeProgress: health,
            campaignScore: signal(0),
            correctNumber: correctAnswers,
            timeBonus: signal(0),
            restoreHealth,
            loseHealth,
            getAppPlayerDataFromLocal: () => ({}),
            calculatePercentageOfCurrentCampaign: () => Promise.resolve({
              questions: campaignQuestions,
              totalQuestion: campaignQuestions.length,
            }),
          },
        },
        { provide: AuthService, useValue: { getUserProfileFromLocal: () => undefined } },
        { provide: FirebaseService, useValue: {} },
        { provide: AlertController, useValue: alertController },
        { provide: ModalController, useValue: modalController },
        { provide: Router, useValue: router },
        { provide: Location, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { params: routeParams } } },
      ],
    }).overrideComponent(Campain0Page, {
      remove: { imports: [HeaderComponent, ProgressBarComponent] },
      add: { imports: [HeaderStubComponent, ProgressBarStubComponent] },
    });
    fixture = TestBed.createComponent(Campain0Page);
  });

  it('shows the hint at 60% and above, and removes it when power drops', fakeAsync(() => {
    power.set(59);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.power-tap-hint')).toBeNull();

    power.set(60);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.power-tap-hint')).not.toBeNull();

    power.set(100);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.power-tap-hint')).not.toBeNull();

    power.set(0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.power-tap-hint')).toBeNull();
    tick(1000);
  }));

  it('hides the hamburger button in the campaign header', fakeAsync(() => {
    fixture.detectChanges();
    const header = fixture.debugElement.query(By.directive(HeaderStubComponent));
    expect(header.componentInstance.menuButton).toBeFalse();
    tick(1000);
  }));

  it('fills only the results pendant using all questions, even after the answer count resets', fakeAsync(() => {
    campaignQuestions = [
      { id: 1, pts: 20 }, { id: 2, pts: 20 },
      { id: 3, pts: 20 }, { id: 4, pts: 20 },
    ];
    routeParams.starScreen = 'true';
    correctAnswers.set(3);
    spyOn(localStorage, 'getItem').and.returnValue('[1,2,3,4]');
    spyOn(localStorage, 'removeItem');
    spyOn(fixture.componentInstance, 'backToStory').and.callFake(async () => {
      correctAnswers.set(0);
    });
    spyOn(fixture.componentInstance, 'showAd').and.resolveTo();

    fixture.detectChanges();
    tick(1000);
    const fill: HTMLElement = fixture.nativeElement.querySelector('.progress-container .progress');
    expect(fixture.componentInstance.questions.length).toBe(0);
    expect(fill.style.height).toBe('75%');
    tick(4000);
  }));

  it('keeps the results pendant empty when there are no campaign questions', fakeAsync(() => {
    routeParams.starScreen = 'true';
    correctAnswers.set(1);
    spyOn(localStorage, 'getItem').and.returnValue('[]');
    spyOn(localStorage, 'removeItem');
    spyOn(fixture.componentInstance, 'backToStory').and.resolveTo();
    spyOn(fixture.componentInstance, 'showAd').and.resolveTo();

    fixture.detectChanges();
    tick(1000);
    expect(fixture.nativeElement.querySelector('.progress').style.height).toBe('0%');
    tick(4000);
  }));

  it('aligns the overlay with the pendant without blocking interactions', fakeAsync(() => {
    fixture.detectChanges();
    const wrapper = fixture.nativeElement.querySelector('.pendant-wrapper').cloneNode(true) as HTMLElement;
    wrapper.style.position = 'relative';
    wrapper.style.height = '500px';
    document.body.appendChild(wrapper);
    const pendant = wrapper.querySelector('.pendant')!;
    const overlay = wrapper.querySelector('.progress-container')!;
    const pendantRect = pendant.getBoundingClientRect();
    const overlayRect = overlay.getBoundingClientRect();

    expect(overlayRect.left).toBeCloseTo(pendantRect.left, 1);
    expect(overlayRect.top).toBeCloseTo(pendantRect.top, 1);
    expect(overlayRect.width).toBeCloseTo(pendantRect.width, 1);
    expect(overlayRect.height).toBeCloseTo(pendantRect.height, 1);
    expect(getComputedStyle(overlay).pointerEvents).toBe('none');
    wrapper.remove();
    tick(1000);
  }));

  it('shows the retreat modal only after confirmation and goes home when dismissed', fakeAsync(() => {
    fixture.destroy();
    fixture = TestBed.createComponent(Campain0Page);
    const removeItem = spyOn(localStorage, 'removeItem');
    let dismissModal = () => {};
    modal.onWillDismiss.and.returnValue(new Promise((resolve) => {
      dismissModal = () => resolve({ data: { path: 'tabs/home' } });
    }));
    fixture.componentInstance.exitCampaign();
    flushMicrotasks();
    const options = alertController.create.calls.mostRecent().args[0];
    expect(options?.message).toContain('30 health damage');
    const buttons = options?.buttons;
    const stay = buttons?.find((button) => typeof button !== 'string' && button.role === 'cancel');
    const exit = buttons?.find((button) => typeof button !== 'string' && button.role === 'confirm');
    expect(stay).toBeDefined();
    if (!stay || typeof stay === 'string' || !exit || typeof exit === 'string' || !exit.handler) {
      fail('Missing exit confirmation buttons');
      return;
    }

    stay.handler?.(undefined);
    expect(loseHealth).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(modalController.create).not.toHaveBeenCalled();

    exit.handler(undefined);
    exit.handler(undefined);
    expect(loseHealth).toHaveBeenCalledOnceWith(30);
    expect(removeItem).toHaveBeenCalledOnceWith(AppConstants.LK_VISIT_CAMPAIGN_QUESTIONS);
    flushMicrotasks();
    expect(modalController.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      component: ModalComponent,
      componentProps: { variant: 'retreat' },
      backdropDismiss: false,
    }));
    expect(modal.present).toHaveBeenCalledOnceWith();
    expect(router.navigate).not.toHaveBeenCalled();
    health.set(0);
    tick(1000);
    expect(modalController.create).toHaveBeenCalledTimes(1);

    dismissModal();
    flushMicrotasks();
    expect(router.navigate).toHaveBeenCalledOnceWith(['tabs/home'], { replaceUrl: true });
  }));

  it('still opens the defeat modal when health runs out', fakeAsync(() => {
    fixture.destroy();
    fixture = TestBed.createComponent(Campain0Page);
    modal.onWillDismiss.and.resolveTo({ data: { path: 'tabs/lives' } });
    health.set(0);
    tick(1000);
    expect(modalController.create).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      component: ModalComponent,
      componentProps: { variant: 'defeat' },
      backdropDismiss: true,
    }));
    expect(router.navigate).toHaveBeenCalledOnceWith(['tabs/lives'], { replaceUrl: true });
  }));

  for (const [type, health] of [['normal', 20], ['special', 40], ['critical', 60]] as const) {
    it(`applies ${health} health when a ${type} strike is confirmed`, async () => {
      await fixture.componentInstance.strike(type);
      const buttons = alertController.create.calls.mostRecent().args[0]?.buttons;
      const confirm = buttons?.find((button) => typeof button !== 'string' && button.role === 'confirm');
      if (!confirm || typeof confirm === 'string' || !confirm.handler) {
        fail('Missing strike confirmation handler');
        return;
      }
      confirm.handler(undefined);
      expect(restoreHealth).toHaveBeenCalledOnceWith(health);
    });
  }
});
