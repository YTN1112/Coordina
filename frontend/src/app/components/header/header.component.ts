import { Component, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { DemoLauncher } from '../../services/demo-launcher.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterModule],
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.css'],
})
export class HeaderComponent {
  readonly auth = inject(AuthService);
  readonly demo = inject(DemoLauncher);

  login(): void {
    this.auth.loginWithMicrosoft();
  }

  logout(): void {
    this.auth.logout();
  }
}
