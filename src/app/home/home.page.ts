import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  RefresherCustomEvent,
  IonContent,
  IonButton,
  IonBadge,
  IonModal,
  AlertController,
  ModalController,
} from '@ionic/angular';
import { Router } from '@angular/router';

import { DataService } from '../services/data.service';
import { addIcons } from 'ionicons';
import {
  logoIonic,
  heart,
  home,
  personCircleOutline,
  cameraOutline,
  personCircle,
} from 'ionicons/icons';
import { AuthService } from '../services/auth.service';
import { FirebaseService, UserData } from '../services/firebase.service';
import {
  AppPlayerData,
  ChapterInterface,
  CompletedRivers,
  GamesInterface,
  Seasons,
} from '../interfaces/chapter-interface';
import { AppConstants } from '../shared/constants/app-constants';
import { AvatarComponent } from '../shared/avatar/avatar.component';
import { Geolocation } from '@capacitor/geolocation';
import { ProgressBarComponent } from '../shared/progress-bar/progress-bar.component';
import { HeaderComponent } from '../shared/header/header.component';
import { ModalComponent } from '../shared/modal/modal.component';
import { firstValueFrom } from 'rxjs';
import { DuelStateService } from '../duel/duel-state.service';
import { clampDuelScore, getDuelLeagueProgress } from '../duel/duel.model';

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [
    CommonModule,
    IonContent,
    IonButton,
    IonBadge,
    AvatarComponent,
    IonBadge,
    IonModal,
    ProgressBarComponent,
    HeaderComponent,
  ],
})
export class HomePage {
  private alertController = inject(AlertController);

  public country: string = AppConstants.DEFAULT_COUNTRY;
  public country_code: string = AppConstants.DEFAULT_COUNTRY_CODE;
  public dataService = inject(DataService);
  public authService = inject(AuthService);
  private firebaseService = inject(FirebaseService);
  private router = inject(Router);
  private modalCtrl = inject(ModalController);
  private changeDetector = inject(ChangeDetectorRef);
  private duelStates = inject(DuelStateService);
  public currentUser: UserData | undefined;
  // public journeyProgress: number = 0;
  public challengeProgress: number = 0;
  public appPlayerData: AppPlayerData | undefined;
  public chapterId: number = 1;
  public gameId: number = 1;
  public campaignId: number = 1;
  public gameInfo: GamesInterface | undefined;
  public chapterInfo: ChapterInterface | undefined;
  public journeyProgressData: any;
  public challengeProgressData: any;
  completedRivers: CompletedRivers | undefined;
  public currentSeason: Seasons | undefined;
  public nextSeason: Seasons | undefined;
  isModalOpen: boolean = false;
  private adFreeOfferOpen = false;
  // imageUrl: string = '';
  constructor() {
    this.authService.guestUserSubject
      .pipe(takeUntilDestroyed())
      .subscribe((user) => {
        this.currentUser = user ?? undefined;
        this.changeDetector.markForCheck();
      });
    addIcons({
      personCircleOutline,
      cameraOutline,
      home,
      personCircle,
      heart,
      logoIonic,
    });
  }

  async ionViewWillEnter() {
    this.currentUser = this.authService.getUserProfileFromLocal();
    if (this.currentUser) {
      this.journeyProgressData = this.dataService.getLevel(
        this.currentUser.exp || 0
      );
    } else {
      await this.askUserToLocationPermission();
      this.currentUser = this.authService.makeGuestUserProfile(
        this.country,
        this.country_code
      );
      this.journeyProgressData = this.dataService.getLevel(
        this.currentUser.exp || 0
      );
    }
    // The saved copy updates currentUser through guestUserSubject.
    this.duelStates
      .syncScore()
      .catch((error) => console.warn('Unable to load the duel score:', error));
    this.currentSeason = await this.firebaseService.getCurrentSeason();
    this.nextSeason = await firstValueFrom(this.firebaseService.getFutureSeasons());
    this.initHomePage();
  }

  isEnrolledInFutureSeason(): boolean {
    return !!this.nextSeason && !!this.currentUser?.mySeasons?.some(
      (season) => season.id === this.nextSeason?.id && season.enrolled === true
    );
  }

  hasStartedCurrentSeason(): boolean {
    return !!this.currentSeason && !!this.currentUser?.mySeasons?.some(
      (season) => season.id === this.currentSeason?.id
    );
  }

  get duelScore(): number {
    return clampDuelScore(this.currentUser?.duelScore);
  }

  get duelProgress() {
    return getDuelLeagueProgress(this.duelScore);
  }

  async askUserToLocationPermission() {
    try {
      const permStatus = await Geolocation.checkPermissions();
      if (permStatus.location !== 'granted') {
        const requestPerm = await Geolocation.requestPermissions();
        if (requestPerm.location !== 'granted') {
          // If location permission is not granted, show an alert
          await this.showPermissionDeniedAlert();
          console.warn('User denied location permission');
          return;
        }
      }

      // Now permission granted, get current position
      const position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 5000,
      });

      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      // Fetch country details using your API
      this.authService.getLocationDetails(lat, lon).subscribe({
        next: (value: any) => {
          if (value && value.country) {
            this.country = value.country || AppConstants.DEFAULT_COUNTRY;
            this.country_code =
              value.country_code || AppConstants.DEFAULT_COUNTRY_CODE;
            if (this.currentUser) {
              this.currentUser.country = this.country;
              this.currentUser.country_code = this.country_code;
              this.authService.saveUserProfileInLocal(this.currentUser);
            }
          }
          // Check if the country and country_code are null or undefined
          if (!this.country || !this.country_code) {
            this.showLocationErrorAlert();
          }
        },
        error: (err) => console.error('Location API error:', err),
      });
    } catch (error) {
      console.error('Error getting location:', error);
      await this.showPermissionDeniedAlert();
    }
  }

  initHomePage() {
    this.dataService.getChapterByIdFromJsonFile(this.chapterId).subscribe({
      next: (value: any) => {
        if (value) {
          this.chapterInfo = value;
          if (this.chapterInfo) {
            this.completedRivers =
              this.dataService.getCompletedRiverQuestionsFromLocal();
            this.challengeProgress = this.completedRivers.questions.filter(
              (CRQ) => CRQ.correct
            ).length;
            this.appPlayerData = this.dataService.getAppPlayerDataFromLocal();

            const allCompletedCampaignsIdsByUser: number[] =
              this.appPlayerData.completedCampaignsIds.sort();
            const allCompletedCampaignsByUser =
              this.appPlayerData.completedCampaigns.sort((a, b) => a.id - b.id);
            const lastIndexOf = allCompletedCampaignsByUser.length - 1;
            const lastCompletedCampaignInfo =
              allCompletedCampaignsByUser[lastIndexOf];
            if (lastCompletedCampaignInfo) {
              this.gameId = lastCompletedCampaignInfo.gameId || this.gameId;
              this.campaignId =
                allCompletedCampaignsIdsByUser[
                  allCompletedCampaignsIdsByUser.length - 1
                ] || this.campaignId;
            }
            this.gameInfo = this.chapterInfo.games.find(
              (game) => game.gameId == this.gameId
            );
            if (this.gameInfo) {
              const currentGameTotalCampaigns = this.gameInfo.campaigns.length;
              const currentGameCompletedCampaignsByUser =
                allCompletedCampaignsByUser.filter(
                  (c) => c.gameId == this.gameId
                );
              const currentGameTotalCompletedCampaignsByUser =
                currentGameCompletedCampaignsByUser.length;
              if (currentGameTotalCampaigns) {
                const isGameCompleted =
                  currentGameTotalCampaigns ==
                  currentGameTotalCompletedCampaignsByUser;
                if (isGameCompleted) {
                  this.gameId = this.gameId + 1;
                }
              }
            }
          }
        }
      },
      error: (err: any) => console.error('FAILD_TO_FETCH_CHAPTER_INFO', err),
    });
  }

  refresh(ev: any) {
    setTimeout(() => {
      (ev as RefresherCustomEvent).detail.complete();
    }, 3000);
  }

  goToHowTo() {
    this.router.navigateByUrl('tabs/home/how-to');
  }

  goToDuel() {
    this.router.navigateByUrl('tabs/home/duel');
  }

  goToGame() {
    /* if(this.appPlayerData) {
      this.appPlayerData.completedCampaignsIds.includes();
    } */
    if (this.dataService.currentLifeProgress() >= 20) {
      this.router.navigate(['tabs/home/game', this.chapterId, this.gameId]);
    } else {
      this.openModal();
    }
  }

  async openModal(): Promise<any> {
    const modal = await this.modalCtrl.create({
      component: ModalComponent,
      cssClass: '',
    });
    modal.present();
    const { data } = await modal.onWillDismiss();
    if (data.path) {
      this.router.navigate([data.path], { replaceUrl: true });
    }
  }

  goToGoldCoin() {
    this.router.navigate(['tabs/home/gold-coins']);
  }

  async offerAdFree(): Promise<void> {
    if (this.adFreeOfferOpen) return;
    this.adFreeOfferOpen = true;
    try {
      const alert = await this.alertController.create({
        cssClass: 'river-alert',
        header: 'Go Ad-Free',
        message: 'Remove automatic ads for one month for 20 gold coins.',
        buttons: [
          { text: 'CANCEL', role: 'cancel', cssClass: 'ask-btn-success' },
          { text: 'CONFIRM', role: 'confirm', cssClass: 'ask-btn-danger' },
        ],
        mode: 'ios',
      });
      await alert.present();
      const { role } = await alert.onDidDismiss();
      if (role !== 'confirm') return;

      const user = this.authService.getUserProfileFromLocal();
      if (!user) {
        await this.showAdFreeMessage('Unable to purchase', 'Your player profile is unavailable.');
        return;
      }
      const now = Date.now();
      const expiry = new Date(now);
      const day = expiry.getUTCDate();
      expiry.setUTCDate(1);
      expiry.setUTCMonth(expiry.getUTCMonth() + 2, 0);
      expiry.setUTCDate(Math.min(day, expiry.getUTCDate()));
      const until = expiry.getTime();

      if (this.authService.isGuest(user)) {
        if (user.adsRemoved || (user.adFreeUntil ?? 0) > now) {
          await this.showAdFreeMessage('Already Ad-Free', 'You already have an active ad-free period.');
          return;
        }
        if (!Number.isFinite(user.totalGoldCoins)) {
          throw new Error('Invalid gold coin balance');
        }
        if (user.totalGoldCoins < AppConstants.AD_FREE_COST) {
          await this.showAdFreeMessage('Not enough gold', 'You need 20 gold coins to go ad-free.');
          return;
        }
        user.totalGoldCoins -= AppConstants.AD_FREE_COST;
        user.adFreeUntil = until;
        this.authService.saveUserProfileInLocal(user);
      } else {
        const result = await this.firebaseService.purchaseAdFree(user.uid, now, until);
        if (result.status === 'already-active') {
          await this.showAdFreeMessage('Already Ad-Free', 'You already have an active ad-free period.');
          return;
        }
        if (result.status === 'insufficient') {
          await this.showAdFreeMessage('Not enough gold', 'You need 20 gold coins to go ad-free.');
          return;
        }
        const latestUser = this.authService.getUserProfileFromLocal();
        if (latestUser?.uid === user.uid) {
          this.authService.saveUserProfileInLocal({
            ...latestUser,
            totalGoldCoins: result.totalGoldCoins,
            adFreeUntil: result.adFreeUntil,
          });
        }
      }
      await this.showAdFreeMessage('Ad-Free Activated', 'Automatic ads are disabled for one month.');
    } catch (error) {
      console.error('Unable to purchase ad-free:', error);
      await this.showAdFreeMessage('Unable to purchase', 'Could not activate ad-free. Please try again.');
    } finally {
      this.adFreeOfferOpen = false;
    }
  }

  private async showAdFreeMessage(header: string, message: string): Promise<void> {
    const alert = await this.alertController.create({
      cssClass: 'river-alert',
      header,
      message,
      buttons: ['OK'],
      mode: 'ios',
    });
    await alert.present();
  }

  yProgressWidth(): string {
    const p =
      (this.challengeProgress / AppConstants.GAME_CHALLENGE_TOTAL_QUESTIONS) *
      100;
    return `${p}%`;
  }

  xProgressWidth(): string {
    const o = this.journeyProgressData.exp || 0;
    const t = this.journeyProgressData.nextLevelExp || 500;
    const p = (o / t) * 100;
    return `${p}%`;
  }

  getFlag() {
    const code = this.currentUser
      ? this.currentUser.country_code
      : AppConstants.DEFAULT_COUNTRY_CODE;
    return this.dataService.getFlagUrl(code);
  }

  async showPermissionDeniedAlert() {
    const alert = await this.alertController.create({
      header: 'Location Permission Denied',
      message:
        'In order to proceed, please enable location access in your device settings.',
      buttons: ['OK'],
    });
    await alert.present();
  }

  async showLocationErrorAlert() {
    const alert = await this.alertController.create({
      header: 'Location Error',
      message:
        'We could not retrieve your location. Please check your location settings and try again.',
      buttons: ['OK'],
    });
    await alert.present();
  }
}
