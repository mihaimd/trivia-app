import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { InterstitialAdPluginEvents } from '@capacitor-community/admob';
import { AdMobWeb } from '@capacitor-community/admob/dist/esm/web';
import { AlertController, ModalController } from '@ionic/angular';
import { Timestamp } from 'firebase/firestore';
import { QuestionInterface } from '../interfaces/chapter-interface';
import { AuthService } from '../services/auth.service';
import { DataService } from '../services/data.service';
import { FirebaseService } from '../services/firebase.service';
import { QuestionRiverPage } from './question-river.page';

describe('QuestionRiverPage voluntary ads', () => {
  let component: QuestionRiverPage;
  let router: jasmine.SpyObj<Router>;
  let showInterstitial: jasmine.Spy;
  let addListener: jasmine.Spy;
  const profile = { adsRemoved: false, adFreeUntil: 0 };
  const question: QuestionInterface = {
    id: 1,
    status: 'TRY_AGAIN',
    question: '',
    noneQuestion: '',
    adQuestion: '',
    goldQuestion: '',
    answers: {},
    date: Timestamp.now(),
    category: '',
    top: '',
    left: '',
    level: 0,
    answtype: '',
    format: '',
    pts: 0,
  };

  beforeEach(() => {
    profile.adsRemoved = false;
    profile.adFreeUntil = Date.now() + 60000;
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    showInterstitial = spyOn(AdMobWeb.prototype, 'showInterstitial').and.resolveTo();
    addListener = spyOn(AdMobWeb.prototype, 'addListener').and.resolveTo({
      remove: jasmine.createSpy('remove').and.resolveTo(),
    });
    spyOn(localStorage, 'setItem');
    TestBed.configureTestingModule({
      imports: [QuestionRiverPage],
      providers: [
        DataService,
        { provide: HttpClient, useValue: {} },
        { provide: AuthService, useValue: { getUserProfileFromLocal: () => profile } },
        { provide: FirebaseService, useValue: {} },
        { provide: Router, useValue: router },
        { provide: AlertController, useValue: {} },
        { provide: ModalController, useValue: {} },
      ],
    });
    component = TestBed.createComponent(QuestionRiverPage).componentInstance;
    component.interstitialReady = true;
  });

  for (const type of ['temporary', 'permanent'] as const) {
    it(`suppresses automatic ads but allows the watch-ad retry with ${type} ad-free status`, async () => {
      if (type === 'permanent') {
        profile.adsRemoved = true;
        profile.adFreeUntil = 0;
      }

      await component.showAd();
      expect(showInterstitial).not.toHaveBeenCalled();

      await component.questionDetail(question, 'WATCH_AD');
      expect(addListener).toHaveBeenCalledWith(
        InterstitialAdPluginEvents.Dismissed, jasmine.any(Function)
      );
      expect(showInterstitial).toHaveBeenCalledTimes(1);
      expect(router.navigate).not.toHaveBeenCalled();

      const onDismissed = addListener.calls.mostRecent().args[1] as () => void;
      onDismissed();
      expect(localStorage.setItem).toHaveBeenCalledWith('tryAgainType', 'ad');
      expect(router.navigate).toHaveBeenCalledOnceWith([
        'tabs/home/q-detail/', 0, 0, 0, question.id, true, true,
      ]);
    });
  }
});
