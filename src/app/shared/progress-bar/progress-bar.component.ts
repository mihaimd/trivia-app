import { Component, inject, effect, Input, Signal, computed, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DataService } from 'src/app/services/data.service';
import { AuthService } from 'src/app/services/auth.service';

@Component({
    selector: 'app-progress-bar',
    templateUrl: './progress-bar.component.html',
    styleUrls: ['./progress-bar.component.scss'],
    imports: [CommonModule]
})
export class ProgressBarComponent {
  @Input() barClass: string = 'gradient';
  @Input() barText: string = 'Health';
  @Input() barWidth: string = '280px';
  @Input() barJustify: string = 'center';
  @Output() progressBarClicked = new EventEmitter<string>();
  private authService: AuthService = inject(AuthService);
  public dataService: DataService = inject(DataService);
  public lifeProgressValue: number = 0;
  public isShaking: boolean = false;
  private prevHp = this.dataService.currentLifeProgress();   // initialized ONCE
  public hours: Signal<number> = computed(() => Math.floor(this.dataService.time() / 3600));
  public minutes: Signal<number> = computed(() => Math.floor((this.dataService.time() % 3600) / 60));
  public seconds: Signal<number> = computed(() => this.dataService.time() % 60);
  constructor() {
    effect((): void => {
      if (this.prevHp > this.dataService.currentLifeProgress() && !this.dataService.lifeCounterRunning()) {
        this.isShaking = true;
        setTimeout(() => {
          this.isShaking = false;
        }, 300);
      }

    });
  }

  get lifeProgress() {
    return `calc(100% - ${this.dataService.currentLifeProgress()}%)`;
  }

  get lifeProgressPercentage() {
    return this.barText + ' ' + Math.ceil((this.dataService.currentLifeProgress() * 100) / 100) + '%';
  }

  get powerProgress() {
    return `${this.dataService.currentPowerProgress()}`;
  }

  get powerProgressWidth() {
    return `calc(100% - ${this.dataService.currentPowerProgress()}%)`;
  }

  get powerProgressPercentage() {
    return `${this.barText} ${this.dataService.currentPowerProgress()}%`;
  }

  progressBarTapped() {
    if(this.barText==='Power') {
      this.progressBarClicked.emit('power');
    }
  }

}
