import { signal } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { AuthService } from '../../services/auth.service';
import { DataService } from '../../services/data.service';
import { ProgressBarComponent } from './progress-bar.component';

describe('ProgressBarComponent', () => {
  let component: ProgressBarComponent;
  let fixture: ComponentFixture<ProgressBarComponent>;
  const power = signal(0);

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [ProgressBarComponent],
      providers: [
        { provide: AuthService, useValue: {} },
        {
          provide: DataService,
          useValue: {
            currentLifeProgress: signal(100),
            currentPowerProgress: power,
            lifeCounterRunning: signal(false),
            time: signal(0),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProgressBarComponent);
    component = fixture.componentInstance;
  }));

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('keeps the Journey power pulse at 80%', () => {
    fixture.componentRef.setInput('barClass', 'power-gradient');
    power.set(79);
    fixture.detectChanges();
    const fill: HTMLElement = fixture.nativeElement.querySelector('.power-gradient');
    expect(fill.classList.contains('critical')).toBeFalse();
    power.set(80);
    fixture.detectChanges();
    expect(fill.classList.contains('critical')).toBeTrue();
    expect(getComputedStyle(fill).animationName).toBe('pulse');
  });
});
