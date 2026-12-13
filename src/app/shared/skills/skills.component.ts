import { Component, OnInit, inject } from '@angular/core';
import {
  IonButton,
  IonContent,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { closeCircle } from 'ionicons/icons';
import { AppConstants } from '../constants/app-constants';

@Component({
  selector: 'app-skills',
  templateUrl: './skills.component.html',
  styleUrls: ['./skills.component.scss'],
  imports: [
    IonContent,
    IonButton,
  ],
})
export class SkillsComponent implements OnInit {
  skill1: string = AppConstants.SKILL1;
  skill2: string = AppConstants.SKILL2;
  selectedSkill: string = '';
  private modalCtrl = inject(ModalController);

  constructor() {
    addIcons({
      closeCircle,
    });
  }

  ngOnInit() {}

  selectSkill(skill: string) {
    this.selectedSkill = skill;
  }

  closeModal() {
    this.modalCtrl.dismiss(this.selectedSkill, 'confirm');
  }
}
