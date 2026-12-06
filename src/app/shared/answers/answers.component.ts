import { Component, Input, OnInit } from '@angular/core';
import {
  IonRadio,
  IonCheckbox,
  IonRadioGroup,
} from '@ionic/angular';

@Component({
  selector: 'app-answers',
  templateUrl: './answers.component.html',
  styleUrls: ['./answers.component.scss'],
  imports: [IonRadio, IonCheckbox, IonRadioGroup],
})
export class AnswersComponent implements OnInit {
  // @Input() public answer: Answer = {type: 'single', options: [''], id: 0};

  constructor() {}

  ngOnInit() {}
}
