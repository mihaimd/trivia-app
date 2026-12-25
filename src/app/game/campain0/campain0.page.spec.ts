import { Location } from '@angular/common';
import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, ModalController } from '@ionic/angular';
import { AuthService } from 'src/app/services/auth.service';
import { DataService } from 'src/app/services/data.service';
import { FirebaseService } from 'src/app/services/firebase.service';
import { HeaderComponent } from 'src/app/shared/header/header.component';
import { ProgressBarComponent } from 'src/app/shared/progress-bar/progress-bar.component';
import { Campain0Page } from './campain0.page';

@Component({ selector: 'app-header', template: '' })
class HeaderStubComponent {}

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
  const power = signal(0);

  beforeEach(() => {
    power.set(0);
    restoreHealth = jasmine.createSpy('restoreHealth');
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
            currentLifeProgress: signal(100),
            campaignScore: signal(0),
            restoreHealth,
            getAppPlayerDataFromLocal: () => ({}),
            calculatePercentageOfCurrentCampaign: () => Promise.resolve({ questions: [] }),
          },
        },
        { provide: AuthService, useValue: { getUserProfileFromLocal: () => undefined } },
        { provide: FirebaseService, useValue: {} },
        { provide: AlertController, useValue: alertController },
        { provide: ModalController, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: Location, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { params: {} } } },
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
