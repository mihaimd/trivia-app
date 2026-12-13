import { Component, OnInit, inject } from '@angular/core';
import {
  IonContent,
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
    IonContent,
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
