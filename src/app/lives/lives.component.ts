import { Component, OnInit, inject } from '@angular/core';

import {
  IonItem,
  IonLabel,
  IonButton,
  IonHeader,
  IonTitle,
  IonToolbar,
  IonSpinner,
  IonChip,
  IonAvatar,
  IonRow,
  IonGrid,
  IonCol,
  IonContent,
} from '@ionic/angular';
import { User } from 'firebase/auth';
import { UserData } from '../services/firebase.service';
import { AuthService } from '../services/auth.service';
import { AlertController } from '@ionic/angular';
import { Router } from '@angular/router';
import { FirebaseService } from '../services/firebase.service';
import { DataService } from '../services/data.service';
import { filter, take } from 'rxjs/operators';

@Component({
  selector: 'app-lives',
  templateUrl: './lives.component.html',
  styleUrls: ['./lives.component.scss'],
  imports: [
    IonItem,
    IonLabel,
    IonButton,
    IonHeader,
    IonTitle,
    IonToolbar,
    IonSpinner,
    IonChip,
    IonAvatar,
    IonRow,
    IonGrid,
    IonCol,
    IonContent,
  ],
})
export class LivesComponent implements OnInit {
  public productBundles: any[] = [
    {
      id: 'lives_5',
      name: 'Health potion',
      description: 'Restores or adds 100 health instantly',
      coins: 5,
      lives: 1,
      image: 'potion.webp',
    },
    {
      id: 'lives_5',
      name: 'Holy health potion',
      description: 'Makes hero invincible for 24 hours',
      coins: 10,
      lives: 3,
      image: 'potion2.webp',
    },
  ];
  private authService: AuthService = inject(AuthService);
  private alertCtrl: AlertController = inject(AlertController);
  private router: Router = inject(Router);
  private firebaseService: FirebaseService = inject(FirebaseService);
  private dataService: DataService = inject(DataService);

  constructor() {}

  ngOnInit() {}

  get currentUser(): UserData | undefined {
    return this.authService.getUserProfileFromLocal();
  }

  buy(product: any) {
    if (this.currentUser && this.currentUser.totalGoldCoins >= product.coins) {
      const user = this.currentUser;
      user.totalGoldCoins -= product.coins;
      if (product.name === 'Holy health potion') {
        user.infiniteHealthUntil = new Date().getTime() + 24 * 60 * 60 * 1000; // 24 hours from now
      }
      this.authService.saveUserProfileInLocal(user);
      if (!this.authService.isGuest(this.currentUser)) {
        this.firebaseService
          .updateUser(this.currentUser.uid, user)
          .then(() => {
            console.log('update coins');
            if (product.name === 'Health potion') {
              this.dataService.currentLifeProgress.update((v) => v + 100);
            }
            this.showAlertForLogin(
              'Success',
              `You have successfully purchased one ${product.name}!`
            );
          })
          .catch((err: any) => {
            console.error('ERR_IN_UPDATE_USER::', err);
            this.showAlertForLogin(
              'Error',
              'Could not update your profile. Please try again.'
            );
            return;
          });
      }
      if (this.dataService.lifeCounterRunning()) {
        this.dataService.stopCounter();
        this.dataService.counterEnded$.pipe(take(1)).subscribe(() => {
          this.dataService.lifeCounterRunning.set(false);
        });
      }
    } else {
      this.showAlertForLogin(
        'Insufficient Coins',
        'You do not have enough gold coins to make this purchase. Please acquire more coins and try again.'
      );
    }
  }

  async showAlertForLogin(header: string, message: string) {
    const alert = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        {
          text: 'OK',
          handler: () => {
            console.log('Login Handle Action confirmed'); // Custom handler logic for OK
          },
        },
      ],
    });
    await alert.present();
  }
}
