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
  IonCard,
  IonCardContent,
  IonCardTitle,
  IonCardHeader,
  IonButton,
  IonFab,
  IonFabButton,
  IonIcon,
  IonFooter,
  IonButtons,
  IonMenuButton,
  IonModal,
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
    IonCard,
    IonCardContent,
    IonCardTitle,
    IonCardHeader,
    IonButton,
    IonFab,
    IonFabButton,
    IonIcon,
    IonFooter,
    IonButtons,
    IonMenuButton,
    IonModal,
  ],
})
export class HowToPage implements OnInit {
  private authService = inject(AuthService);
  private firebaseService = inject(FirebaseService);

  readonly router = inject(Router);
  private readonly alertController = inject(AlertController);
  isModalOpen: boolean = false;
  public currentSeason: Seasons | undefined;
  private currentUser: UserData | undefined;
  constructor() {
    addIcons({ personCircleOutline, cameraOutline, home, heart, logoIonic });
  }

  ngOnInit() {
    this.currentUser = this.authService.getUserProfileFromLocal();
    this.firebaseService.getActiveSeason().subscribe((season) => {
      if (season) {
        this.currentSeason = season;
      }
    });
  }

  async goToQuestions(): Promise<void> {
    if (this.currentUser) {
      if (this.currentUser.isChallengeStart) {
        if (this.currentSeason) {
          if (
            this.currentUser.mySeasons &&
            this.currentUser.mySeasons.length > 0
          ) {
            const MYS = this.currentUser.mySeasons.find(
              (s) => s.id == this.currentSeason?.id
            );
            console.log('here');
            if (MYS === undefined) {
              this.currentUser.mySeasons.push({
                id: this.currentSeason?.id,
                startDate: new Date().getTime(),
              });
            }
          } else {
            this.currentUser.mySeasons = [];
            this.currentUser.mySeasons.push({
              id: this.currentSeason?.id,
              startDate: new Date().getTime(),
            });
          }
          this.authService.saveUserProfileInLocal(this.currentUser);
          if (this.authService.isGuest(this.currentUser) === false) {
            this.firebaseService.updateUser(this.currentUser.uid, {
              mySeasons: this.currentUser.mySeasons,
            });
          }
          this.router.navigateByUrl('tabs/home/question-river');
        } else {
          alert(
            'There is no active season right now. Please wait for the next season to start.'
          );
        }
      } else {
        if (this.currentUser?.isChallengeStart) {
          const alertButtons = [
            {
              text: 'OK',
              role: 'confirm',
              cssClass: 'ask-btn-success',
            },
          ];
          const alert = await this.alertController.create({
            header: 'Season Enrollement',
            message: 'You are already enrolled, the season will start soon!',
            buttons: alertButtons,
            mode: 'ios',
          });
          await alert.present();
        } else {
          const alertButtons = [
            {
              text: 'OK',
              role: 'confirm',
              cssClass: 'ask-btn-success',
            },
          ];
          const alert = await this.alertController.create({
            header: 'Season Enrollement',
            message:
              'Do you want to enroll in the next season? It will start soon!',
            buttons: alertButtons,
            mode: 'ios',
          });
          await alert.present();
          this.currentUser.isChallengeStart = true;
          this.authService.saveUserProfileInLocal(this.currentUser);
        }
      }
    }
  }

  setOpen(x: boolean) {
    this.isModalOpen = x;
  }
}
