import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { DemoLauncher } from '../../services/demo-launcher.service';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css']
})
export class HomeComponent {
  readonly auth = inject(AuthService);
  readonly demo = inject(DemoLauncher);

  /** True when a private page sent the visitor here because they were not signed in. */
  readonly signInRequired = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.get('signin') === 'required')),
    { initialValue: false },
  );
}
