import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Auth } from '@angular/fire/auth';
import { AlertController } from '@ionic/angular';
import { FirebaseError } from 'firebase/app';
import { AuthService } from './auth.service';

describe('AuthService Facebook errors', () => {
  it('displays the Firebase error code without exposing error details', async () => {
    const alert = jasmine.createSpyObj<HTMLIonAlertElement>('alert', ['present']);
    alert.present.and.resolveTo();
    const controller = jasmine.createSpyObj<AlertController>('AlertController', ['create']);
    controller.create.and.resolveTo(alert);
    spyOn(console, 'error');
    TestBed.configureTestingModule({
      providers: [
        { provide: Auth, useValue: {} },
        { provide: AlertController, useValue: controller },
        { provide: HttpClient, useValue: {} },
      ],
    });

    await TestBed.inject(AuthService).showFacebookSignInError(
      new FirebaseError('auth/unauthorized-domain', 'private details')
    );

    expect(controller.create).toHaveBeenCalledWith(jasmine.objectContaining({
      header: 'Facebook sign-in failed',
      message: 'Could not sign in with Facebook (auth/unauthorized-domain). Please try again.',
    }));
    expect(alert.present).toHaveBeenCalled();
  });
});
