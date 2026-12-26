import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class NavigationVisibilityService {
  private readonly router = inject(Router);

  readonly hidden = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => {
        let route = this.router.routerState.snapshot.root;
        while (route.firstChild) {
          route = route.firstChild;
          if (route.data['hideNavigation']) {
            return true;
          }
        }
        return false;
      }),
    ),
    { initialValue: false },
  );
}
