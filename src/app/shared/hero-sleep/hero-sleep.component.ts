import { Component, inject } from '@angular/core';
import { IonContent, ModalController } from '@ionic/angular';
import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';
import { PluginListenerHandle } from '@capacitor/core';
import { AuthService } from '../../services/auth.service';
import { DataService } from '../../services/data.service';
import { FirebaseService } from '../../services/firebase.service';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-hero-sleep',
  templateUrl: './hero-sleep.component.html',
  styleUrls: ['./hero-sleep.component.scss'],
  imports: [IonContent],
})
export class HeroSleepComponent {
  private readonly pendingRewardKey = 'TriviaAppPendingHeroSleepReward';
  private modalCtrl = inject(ModalController);
  private authService = inject(AuthService);
  private firebaseService = inject(FirebaseService);
  private dataService = inject(DataService);
  busy = false;
  error = '';
  private rewardEarned = false;

  get canClose(): boolean {
    return !this.busy;
  }

  async close(): Promise<void> {
    if (this.canClose) {
      await this.modalCtrl.dismiss();
    }
  }

  async sleep(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      const user = this.authService.getUserProfileFromLocal();
      if (!user) {
        this.error = 'Your player profile is unavailable. Please try again.';
        return;
      }
      let pending = this.getPendingReward();
      if (pending && pending.uid !== user.uid) {
        this.error = 'Return to the original profile to claim your pending reward.';
        return;
      }
      this.rewardEarned = !!pending;
      if (!pending && user.lastHeroSleepDay === this.today()) {
        this.error = 'Your hero has already slept today. Come back after midnight.';
        return;
      }
      if (!pending) {
        const adId = environment.admob.androidRewardedAdUnitId;
        if (!adId) {
          this.error = 'Rewarded ads are not configured yet. Please try again later.';
          return;
        }
        this.rewardEarned = await this.watchRewardedAd(adId);
        if (!this.rewardEarned) {
          this.error = 'Finish the ad to restore your health.';
          return;
        }
        pending = { uid: user.uid, id: `${user.uid}:${Date.now()}` };
        localStorage.setItem(this.pendingRewardKey, JSON.stringify(pending));
      }

      const latestUser = this.authService.getUserProfileFromLocal();
      if (!latestUser || latestUser.uid !== user.uid) {
        this.error = 'Your player profile changed. Please return to the original profile to claim your reward.';
        return;
      }
      const day = this.today();
      if (this.authService.isGuest(latestUser)) {
        if (latestUser.lastHeroSleepDay === day && latestUser.lastHeroSleepClaimId !== pending.id) {
          localStorage.removeItem(this.pendingRewardKey);
          this.rewardEarned = false;
          this.error = 'Your hero has already slept today. Come back after midnight.';
          return;
        }
      } else {
        const claimed = await this.firebaseService.claimHeroSleep(latestUser.uid, day, pending.id);
        if (!claimed) {
          localStorage.removeItem(this.pendingRewardKey);
          this.rewardEarned = false;
          this.error = 'Your hero has already slept today. Come back after midnight.';
          return;
        }
      }
      const currentUser = this.authService.getUserProfileFromLocal();
      if (!currentUser || currentUser.uid !== latestUser.uid) {
        this.error = 'Return to the original profile to claim your pending reward.';
        return;
      }
      this.authService.saveUserProfileInLocal({
        ...currentUser, lastHeroSleepDay: day, lastHeroSleepClaimId: pending.id,
      });
      this.dataService.restoreHealth(100);
      localStorage.removeItem(this.pendingRewardKey);
      this.rewardEarned = false;
      await this.modalCtrl.dismiss({ restored: true });
    } catch (error) {
      console.error('Unable to put hero to sleep:', error);
      this.error = this.rewardEarned
        ? 'Your reward could not be saved. Please tap below to try again.'
        : 'The rewarded ad is unavailable. Please try again later.';
    } finally {
      this.busy = false;
    }
  }

  private getPendingReward(): { uid: string; id: string } | undefined {
    const stored = localStorage.getItem(this.pendingRewardKey);
    if (!stored) return undefined;
    const value: unknown = JSON.parse(stored);
    if (
      typeof value !== 'object' || value === null ||
      !('uid' in value) || typeof value.uid !== 'string' ||
      !('id' in value) || typeof value.id !== 'string'
    ) {
      throw new Error('Invalid pending hero sleep reward');
    }
    return { uid: value.uid, id: value.id };
  }

  private today(): string {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private async watchRewardedAd(adId: string): Promise<boolean> {
    const listeners: PluginListenerHandle[] = [];
    try {
      await AdMob.prepareRewardVideoAd({ adId });
      let rewarded = false;
      let finish: (value: boolean) => void = () => {};
      let fail: (reason: unknown) => void = () => {};
      const result = new Promise<boolean>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      listeners.push(await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
        rewarded = true;
      }));
      listeners.push(await AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
        finish(rewarded);
      }));
      listeners.push(await AdMob.addListener(RewardAdPluginEvents.FailedToShow, (error) => {
        fail(error);
      }));
      AdMob.showRewardVideoAd().catch(fail);
      return await result;
    } finally {
      await Promise.all(listeners.map((listener) => listener.remove()));
    }
  }
}
