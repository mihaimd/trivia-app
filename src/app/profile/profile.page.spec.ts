import { Component, Input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertController, MenuController, ModalController } from '@ionic/angular';
import { AuthService } from '../services/auth.service';
import { DataService } from '../services/data.service';
import { FirebaseService, UserData } from '../services/firebase.service';
import { AvatarComponent } from '../shared/avatar/avatar.component';
import { CountryDropdownComponent } from '../shared/country-dropdown/country-dropdown.component';
import { HeroSleepComponent } from '../shared/hero-sleep/hero-sleep.component';
import { ProfilePage } from './profile.page';
import { Capacitor } from '@capacitor/core';
import { UserCredential } from 'firebase/auth';

@Component({ selector: 'app-avatar', template: '' })
class AvatarStubComponent {
  @Input() currentUser: UserData | undefined;
  @Input() canUpload = false;
}

@Component({ selector: 'app-country-dropdown', template: '' })
class CountryStubComponent {}

describe('ProfilePage hero sleep', () => {
  it('opens the sleep modal from the card below the avatar', async () => {
    const modal = jasmine.createSpyObj<HTMLIonModalElement>('modal', ['present', 'onDidDismiss']);
    modal.present.and.resolveTo();
    modal.onDidDismiss.and.resolveTo({ data: { restored: true } });
    const modalController = jasmine.createSpyObj<ModalController>('ModalController', ['create']);
    modalController.create.and.resolveTo(modal);
    const authService = jasmine.createSpyObj<AuthService>('AuthService', ['getUserProfileFromLocal', 'isGuest']);
    authService.getUserProfileFromLocal.and.returnValue(undefined);
    TestBed.configureTestingModule({
      imports: [ProfilePage],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: DataService, useValue: {
          getAvatars: () => [],
          getCompletedRiverQuestionsFromLocal: () => ({ questions: [], questionIds: [] }),
          getAppPlayerDataFromLocal: () => ({ completedCampaigns: [], completedCampaignsIds: [] }),
        } },
        { provide: FirebaseService, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: AlertController, useValue: {} },
        { provide: MenuController, useValue: {} },
        { provide: ModalController, useValue: modalController },
      ],
    }).overrideComponent(ProfilePage, {
      remove: { imports: [AvatarComponent, CountryDropdownComponent] },
      add: { imports: [AvatarStubComponent, CountryStubComponent] },
    });

    const fixture = TestBed.createComponent(ProfilePage);
    fixture.detectChanges();
    const cards: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('ion-card');
    const button = cards[1].querySelector('button')!;
    expect(button.textContent).toContain('Put hero to sleep');
    const updatedUser = { uid: 'user', lastHeroSleepDay: '2026-12-28' } as UserData;
    authService.getUserProfileFromLocal.and.returnValue(updatedUser);
    button.click();
    await fixture.whenStable();
    expect(modalController.create).toHaveBeenCalledOnceWith({
      component: HeroSleepComponent, backdropDismiss: false,
    });
    expect(modal.present).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.currentUser).toBe(updatedUser);
  });
});

describe('ProfilePage Facebook sign-in', () => {
  let page: ProfilePage;
  let auth: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'getUserProfileFromLocal', 'signInWithFacebook', 'showFacebookSignInError',
    ]);
    auth.getUserProfileFromLocal.and.returnValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: DataService, useValue: {
          getAvatars: () => [],
          getCompletedRiverQuestionsFromLocal: () => ({ questions: [], questionIds: [] }),
          getAppPlayerDataFromLocal: () => ({ completedCampaigns: [], completedCampaignsIds: [] }),
        } },
        { provide: FirebaseService, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: AlertController, useValue: {} },
        { provide: MenuController, useValue: {} },
        { provide: ModalController, useValue: {} },
      ],
    });
    page = TestBed.runInInjectionContext(() => new ProfilePage());
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(false);
  });

  it('starts the popup immediately and uses the signed-in account', async () => {
    const result = { user: { uid: 'facebook-user' }, providerId: 'facebook.com' } as UserCredential;
    auth.signInWithFacebook.and.resolveTo(result);
    spyOn(page, 'askUserToLocationPermission');
    spyOn(page, 'makeDataForUsersCollection');

    const login = page.signInWithFacebook();
    expect(auth.signInWithFacebook).toHaveBeenCalled();
    expect(page.askUserToLocationPermission).not.toHaveBeenCalled();
    await login;

    expect(page.makeDataForUsersCollection).toHaveBeenCalledWith(result);
  });

  it('clears the spinner and displays popup errors', async () => {
    const error = new Error('popup failed');
    auth.signInWithFacebook.and.rejectWith(error);
    auth.showFacebookSignInError.and.resolveTo();

    await page.signInWithFacebook();
    await Promise.resolve();

    expect(page.spinner).toBeNull();
    expect(auth.showFacebookSignInError).toHaveBeenCalledWith(error);
  });
});
