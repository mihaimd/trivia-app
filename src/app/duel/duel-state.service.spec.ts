import { TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { AuthService } from '../services/auth.service';
import { UserData } from '../services/firebase.service';
import { DuelStateService } from './duel-state.service';

describe('DuelStateService guest score', () => {
  it('saves the first result relative to the starting score', async () => {
    let profile = { uid: 'guest' } as UserData;
    const auth = {
      getUserProfileFromLocal: () => profile,
      isGuest: () => true,
      saveUserProfileInLocal: (user: UserData) => { profile = user; },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: Firestore, useValue: {} },
      ],
    });
    const service = TestBed.inject(DuelStateService);
    expect(await service.addScore('guest', 100)).toEqual({ before: 3750, after: 3850 });
    expect(profile.duelScore).toBe(3850);
    expect(await service.addScore('guest', -50)).toEqual({ before: 3850, after: 3800 });
    profile = { ...profile, duelScore: undefined };
    expect(await service.addScore('guest', -50)).toEqual({ before: 3750, after: 3700 });
  });
});
