import { TestBed } from '@angular/core/testing';
import { Auth } from '@angular/fire/auth';
import { Firestore } from '@angular/fire/firestore';
import { Functions } from '@angular/fire/functions';
import { AuthService } from '../services/auth.service';
import { UserData } from '../services/firebase.service';
import { DuelStateService } from './duel-state.service';

describe('DuelStateService', () => {
  let user: { uid: string; isAnonymous: boolean } | null;
  let profile: UserData;
  let authService: jasmine.SpyObj<AuthService>;
  let service: DuelStateService;

  beforeEach(() => {
    user = { uid: 'a', isAnonymous: false };
    profile = { uid: 'a', duelScore: 3850 } as UserData;
    authService = jasmine.createSpyObj<AuthService>('AuthService', [
      'getUserProfileFromLocal',
      'saveUserProfileInLocal',
    ]);
    authService.getUserProfileFromLocal.and.callFake(() => profile);
    TestBed.configureTestingModule({
      providers: [
        { provide: Firestore, useValue: {} },
        { provide: Functions, useValue: {} },
        { provide: Auth, useValue: { authStateReady: async () => {}, get currentUser() { return user; } } },
        { provide: AuthService, useValue: authService },
      ],
    });
    service = TestBed.inject(DuelStateService);
  });

  it('only lets a signed-in player duel', async () => {
    expect(await service.signedInUid()).toBe('a');
    user = { uid: 'a', isAnonymous: true };
    expect(await service.signedInUid()).toBeUndefined();
    user = null;
    expect(await service.signedInUid()).toBeUndefined();
  });

  it('caches the server score without ever saving an undefined field', () => {
    service.saveScore('someone-else', 100);
    service.saveScore('a', 3850);
    expect(authService.saveUserProfileInLocal).not.toHaveBeenCalled();

    service.saveScore('a', undefined);
    const saved = authService.saveUserProfileInLocal.calls.mostRecent().args[0];
    expect('duelScore' in saved).toBeFalse();
  });
});
