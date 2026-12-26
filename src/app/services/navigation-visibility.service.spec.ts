import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes } from '@angular/router';
import { routes } from '../app.routes';
import { NavigationVisibilityService } from './navigation-visibility.service';

@Component({ template: '' })
class RouteStubComponent {}

describe('NavigationVisibilityService', () => {
  let router: Router;
  let navigation: NavigationVisibilityService;

  beforeEach(() => {
    const tabRoutes = routes.find((route) => route.path === 'tabs')?.children;
    if (!tabRoutes) {
      throw new Error('Tabs routes are missing');
    }
    const testRoutes: Routes = [{
      path: 'tabs',
      children: tabRoutes
        .filter((route) => route.path)
        .map((route) => ({
          path: route.path,
          data: route.data,
          component: RouteStubComponent,
        })),
    }];
    TestBed.configureTestingModule({ providers: [provideRouter(testRoutes)] });
    router = TestBed.inject(Router);
    navigation = TestBed.inject(NavigationVisibilityService);
  });

  it('hides navigation on campaign and question routes and restores it afterwards', async () => {
    await router.navigateByUrl('/tabs/home');
    expect(navigation.hidden()).toBeFalse();

    await router.navigateByUrl('/tabs/home/campain0/1/1/1/false');
    expect(navigation.hidden()).toBeTrue();

    await router.navigateByUrl('/tabs/home/q-detail/1/1/1/2/false/false?source=campaign');
    expect(navigation.hidden()).toBeTrue();

    await router.navigateByUrl('/tabs/home/q-detail/0/0/0/2/true/true');
    expect(navigation.hidden()).toBeTrue();

    await router.navigateByUrl('/tabs/home/campain0/1/1/1/true');
    expect(navigation.hidden()).toBeTrue();

    await router.navigateByUrl('/tabs/home/game/1/1');
    expect(navigation.hidden()).toBeFalse();

    await router.navigateByUrl('/tabs/home/question-river');
    expect(navigation.hidden()).toBeFalse();
  });
});
