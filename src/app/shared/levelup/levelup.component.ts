import { Component, OnInit, inject } from '@angular/core';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { closeCircle } from 'ionicons/icons';
import { AuthService } from 'src/app/services/auth.service';

@Component({
  selector: 'app-levelup',
  templateUrl: './levelup.component.html',
  styleUrls: ['./levelup.component.scss'],
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonIcon,
  ],
})
export class LevelupComponent implements OnInit {
  private modalCtrl = inject(ModalController);
  private authService = inject(AuthService);

  selectedSkill: string | null;
  constructor() {
    addIcons({ closeCircle });
    this.selectedSkill = '';
    const currentUser = this.authService.getUserProfileFromLocal();
    if (currentUser) {
      this.selectedSkill = currentUser.skill;
    }
  }

  ngOnInit() {}

  closeModal(data: any | null, role: string = 'cancel') {
    this.modalCtrl.dismiss(data, role);
  }
}
