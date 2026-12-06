import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { DemoLauncher } from '../../services/demo-launcher.service';
import { hasPendingInvite } from '../../services/return-to';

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
  private readonly query = inject(ActivatedRoute).queryParamMap;

  /** True when a private page sent the visitor here because they were not signed in. */
  readonly signInRequired = toSignal(
    this.query.pipe(map((params) => params.get('signin') === 'required')),
    { initialValue: false },
  );

  /** True when the visitor followed someone's invite link to an event. */
  readonly invited = toSignal(
    this.query.pipe(map((params) => /^\/event\//.test(params.get('next') ?? '') && hasPendingInvite())),
    { initialValue: false },
  );
}
