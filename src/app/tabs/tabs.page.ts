import { Component, OnInit, ViewChild, inject } from '@angular/core';

import { FormsModule } from '@angular/forms';
import {
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
  IonTabs,
  IonTabBar,
  IonTabButton,
  IonLabel,
  IonIcon,
  IonFab,
  IonFabButton,
  IonRouterOutlet,
} from '@ionic/angular';
import { Router } from '@angular/router';
import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  home,
  homeOutline,
  personCircle,
  personCircleOutline,
  settings,
  settingsOutline,
  trophy,
  trophyOutline,
} from 'ionicons/icons';
import { AppConstants } from '../shared/constants/app-constants';
import { SoundService } from '../services/sound.service';

@Component({
  selector: 'app-tabs',
  templateUrl: './tabs.page.html',
  styleUrls: ['./tabs.page.scss'],
  imports: [
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
    IonTabs,
    IonTabBar,
    IonTabButton,
    IonLabel,
    IonIcon,
    IonFab,
    IonFabButton,
    FormsModule,
    IonRouterOutlet,
  ],
})
export class TabsPage implements OnInit {
  private router = inject(Router);
  private sound = inject(SoundService);

  constructor() {
    addIcons({
      home,
      homeOutline,
      personCircle,
      personCircleOutline,
      trophy,
      trophyOutline,
      alertCircleOutline,
      settings,
      settingsOutline,
    });
  }

  ngOnInit() {}
  onFabClick() {}
  animateTabClick(m: number, event: MouseEvent) {
    localStorage.removeItem(AppConstants.LK_VISIT_CAMPAIGN_QUESTIONS);
    localStorage.setItem(AppConstants.LK_ACTIVE_MENU, `${m}`);
    if (localStorage.getItem(AppConstants.LK_TIMER_IS_PLAYING)) {
      localStorage.removeItem(AppConstants.LK_TIMER_IS_PLAYING);
      this.sound.stop('timer');
    }
    if (m == 1) {
      this.router.navigate(['tabs/home']);
    }
  }
}
