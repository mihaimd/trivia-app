import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { AlertController, MenuController } from '@ionic/angular';
import { UserCredential } from 'firebase/auth';
import { AuthService } from '../services/auth.service';
import { DataService } from '../services/data.service';
import { FirebaseService, UserData } from '../services/firebase.service';
import { SignupPage } from './signup.page';

describe('SignupPage Facebook sign-in', () => {
  let page: SignupPage;
  let auth: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    auth = jasmine.createSpyObj<AuthService>('AuthService', [
      'signInWithFacebook', 'showFacebookSignInError',
    ]);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: DataService, useValue: {} },
        { provide: FirebaseService, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: AlertController, useValue: {} },
        { provide: MenuController, useValue: {} },
      ],
    });
    page = TestBed.runInInjectionContext(() => new SignupPage());
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(false);
  });

  it('starts the popup immediately and creates the signed-in profile', async () => {
    const result = { user: { uid: 'facebook-user' }, providerId: 'facebook.com' } as UserCredential;
    const profile = { uid: 'facebook-user' } as UserData;
    auth.signInWithFacebook.and.resolveTo(result);
    spyOn(page, 'askUserToLocationPermission');
    spyOn(page, 'makeDataForUsersCollection').and.returnValue(profile);
    spyOn(page, 'createUser').and.resolveTo();

    const login = page.signInWithFacebook();
    expect(auth.signInWithFacebook).toHaveBeenCalled();
    expect(page.askUserToLocationPermission).not.toHaveBeenCalled();
    await login;

    expect(page.makeDataForUsersCollection).toHaveBeenCalledWith(result);
    expect(page.createUser).toHaveBeenCalledWith(profile);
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
