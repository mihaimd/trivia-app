import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ModalController } from '@ionic/angular';
import { HeaderComponent } from '../header/header.component';
import { ModalComponent } from './modal.component';

@Component({ selector: 'app-header', template: '' })
class HeaderStubComponent {
  @Input() menuButton = false;
}

describe('ModalComponent', () => {
  let component: ModalComponent;
  let fixture: ComponentFixture<ModalComponent>;
  let modalController: jasmine.SpyObj<ModalController>;

  beforeEach(() => {
    modalController = jasmine.createSpyObj<ModalController>('ModalController', ['dismiss']);
    TestBed.configureTestingModule({
      imports: [ModalComponent],
      providers: [
        { provide: ModalController, useValue: modalController },
        { provide: Router, useValue: {} },
      ],
    }).overrideComponent(ModalComponent, {
      set: { providers: [] },
      remove: { imports: [HeaderComponent] },
      add: { imports: [HeaderStubComponent] },
    });
    fixture = TestBed.createComponent(ModalComponent);
    component = fixture.componentInstance;
  });

  it('keeps the existing defeat options by default', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('DEFEAT!');
    expect(fixture.nativeElement.querySelectorAll('button').length).toBe(2);
    expect(fixture.nativeElement.querySelector('app-header')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('ion-content.retreat')).toBeNull();
  });

  it('shows the retreat message and one home button', () => {
    component.variant = 'retreat';
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('ion-content.retreat')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-header')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Your hero retreats');
    const buttons: NodeListOf<HTMLButtonElement> = fixture.nativeElement.querySelectorAll('button');
    expect(buttons.length).toBe(1);
    expect(buttons[0].textContent).toContain('Go to home');
    buttons[0].click();
    expect(modalController.dismiss).toHaveBeenCalledOnceWith({ path: 'tabs/home' });
  });
});
