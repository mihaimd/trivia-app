import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { addIcons } from 'ionicons';
import {
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
  IonButtons,
  IonMenuButton,
  AlertController,
} from '@ionic/angular';
import {
  logoIonic,
  heart,
  home,
  personCircleOutline,
  cameraOutline,
} from 'ionicons/icons';
import { AuthService } from '../services/auth.service';
import { FirebaseService, UserData } from '../services/firebase.service';
import { Seasons } from '../interfaces/chapter-interface';

@Component({
  selector: 'app-how-to',
  templateUrl: './how-to.page.html',
  styleUrls: ['./how-to.page.scss'],
  imports: [
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
    CommonModule,
    FormsModule,
    IonButtons,
    IonMenuButton,
  ],
})
export class HowToPage implements OnInit {
  private authService = inject(AuthService);
  private firebaseService = inject(FirebaseService);

  readonly router = inject(Router);
  private readonly alertController = inject(AlertController);
  isModalOpen: boolean = false;
  public activeSeason: Seasons | undefined;
  public futureSeason: Seasons | undefined;
  private currentUser: UserData | undefined;
  constructor() {
    addIcons({ personCircleOutline, cameraOutline, home, heart, logoIonic });
  }

  ngOnInit() {
    this.currentUser = this.authService.getUserProfileFromLocal();
    this.firebaseService.getActiveSeason().subscribe((season) => {
      if (season) {
        this.activeSeason = season;
      }
    });

    this.firebaseService.getFutureSeasons().subscribe((season) => {
      if (season) {
        this.futureSeason = season;
      }
    });
  }

  async goToQuestions(): Promise<void> {
    if (this.currentUser) {
      if (this.activeSeason) {
        if (!this.currentUser?.mySeasons) {
          this.currentUser.mySeasons = [];
        }

        if (
          !this.currentUser?.mySeasons?.find(
            (s) => s.id === this.activeSeason?.id
          )
        ) {
          this.currentUser.mySeasons.push({
            id: this.activeSeason?.id,
            startDate: new Date().getTime(),
            enrolled: false,
            score: 0,
            timeBonus: 0
          });

          this.updateUser(this.currentUser);
        }
        this.router.navigateByUrl('tabs/home/question-river');
      } else {
        const alertButtons = [
          {
            text: 'OK',
            role: 'confirm',
            cssClass: 'ask-btn-success',
            handler: () => {
              this.setAsEnrolled();
            },
          },
          {
            text: 'Cancel',
            role: 'cancel',
            cssClass: 'ask-btn-cancel',
          },
        ];
        const alert = await this.alertController.create({
          header: 'Season Enrollement',
          message: !this.currentUser?.mySeasons?.find(
            (s) => s.id === this.futureSeason?.id
          )
            ? 'Enroll in the next season starting ' +
              (this.futureSeason
                ? this.futureSeason.startDate.toDate()
                : 'soon') +
              ' and get 50 <img src="/assets/img/goldCoin.png" class="goldCoinImg" alt="gold coins" /> reward'
            : 'You are already enrolled in the next season',
          buttons: alertButtons,
          mode: 'ios',
        });
        await alert.present();
      }
    }
  }

  setAsEnrolled() {
    if (this.currentUser) {
      if (!this.currentUser?.mySeasons) {
        this.currentUser.mySeasons = [];
      }
      if (
        this.futureSeason &&
        !this.currentUser?.mySeasons?.find(
          (s) => s.id === this.futureSeason?.id
        )
      ) {
        this.currentUser.mySeasons.push({
          id: this.futureSeason?.id,
          startDate: new Date().getTime(),
          enrolled: true,
          score: 0,
          timeBonus: 0
        });

        this.currentUser.totalGoldCoins += 50;
        this.updateUser(this.currentUser);
      }
    }
  }

  updateUser(user: UserData) {
    this.authService.saveUserProfileInLocal(user);
    if (this.authService.isGuest(user) === false) {
      this.firebaseService.updateUser(user.uid, {
        mySeasons: user.mySeasons,
        totalGoldCoins: user.totalGoldCoins,
        timeBonus: user.timeBonus
      });
    }
  }

  setOpen(x: boolean) {
    this.isModalOpen = x;
  }
}
