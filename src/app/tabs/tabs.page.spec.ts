import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NavigationVisibilityService } from '../services/navigation-visibility.service';
import { SoundService } from '../services/sound.service';
import { TabsPage } from './tabs.page';

describe('TabsPage', () => {
  let fixture: ComponentFixture<TabsPage>;
  const hidden = signal(false);

  beforeEach(() => {
    hidden.set(false);
    TestBed.configureTestingModule({
      imports: [TabsPage],
      providers: [
        provideRouter([]),
        { provide: NavigationVisibilityService, useValue: { hidden } },
        { provide: SoundService, useValue: {} },
      ],
    });
    fixture = TestBed.createComponent(TabsPage);
  });

  it('hides and restores the bottom tab bar as navigation visibility changes', () => {
    fixture.detectChanges();
    const tabBar: HTMLElement = fixture.nativeElement.querySelector('ion-tab-bar');
    expect(tabBar.style.display).not.toBe('none');

    hidden.set(true);
    fixture.detectChanges();
    expect(tabBar.style.display).toBe('none');

    hidden.set(false);
    fixture.detectChanges();
    expect(tabBar.style.display).not.toBe('none');
  });
});
