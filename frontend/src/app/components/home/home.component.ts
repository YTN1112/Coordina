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

  /** The event the visitor was invited to, when they followed someone's invite link. */
  readonly inviteEventId = toSignal(
    this.query.pipe(
      map((params) => {
        const match = /^\/event\/([a-f0-9]{24})(?:[/?#]|$)/i.exec(params.get('next') ?? '');
        return match && hasPendingInvite() ? match[1] : null;
      }),
    ),
    { initialValue: null },
  );
}
