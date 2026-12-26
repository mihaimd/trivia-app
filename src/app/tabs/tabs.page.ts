import { Component, inject } from '@angular/core';

import { FormsModule } from '@angular/forms';
import {
  IonTabs,
  IonTabBar,
  IonTabButton,
  IonLabel,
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
import { NavigationVisibilityService } from '../services/navigation-visibility.service';

@Component({
  selector: 'app-tabs',
  templateUrl: './tabs.page.html',
  styleUrls: ['./tabs.page.scss'],
  imports: [
    IonTabs,
    IonTabBar,
    IonTabButton,
    IonLabel,
    FormsModule,
  ],
})
export class TabsPage {
  private router = inject(Router);
  private sound = inject(SoundService);
  readonly navigation = inject(NavigationVisibilityService);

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
