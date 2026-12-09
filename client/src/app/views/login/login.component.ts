import { Router } from "@angular/router";
import { ToastService } from "app/services/toast.service";
import { AuthService } from "app/services/auth.service";
import {
  ChangeDetectorRef,
  Component,
  Output,
  EventEmitter,
  inject,
  ChangeDetectionStrategy,
} from "@angular/core";
import { NgForm, FormsModule } from "@angular/forms";
import { HeaderMenuComponent } from "../../shared/components/header-menu/header-menu.component";

@Component({
  selector: "login",
  templateUrl: "login.component.html",
  styleUrls: ["login.component.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [HeaderMenuComponent, FormsModule],
})
export class LoginComponent {
  private readonly changeDetectorRef = inject(ChangeDetectorRef);

  authService = inject(AuthService);
  private toastService = inject(ToastService);
  private router = inject(Router);

  @Output()
  login: EventEmitter<any> = new EventEmitter();

  @Output()
  cancel: EventEmitter<any> = new EventEmitter();

  wrongPassword: boolean = false;

  constructor() {
    const authService = this.authService;
    const router = this.router;

    if (authService.logged) {
      void authService.renewToken().then(() => {
        if (authService.logged) void router.navigate(["/admin/profily"]);
      });
    }
  }

  submit(form: NgForm) {
    this.wrongPassword = false;

    let loginData = form.value;

    this.authService
      .login(loginData)
      .then(user => {
        this.login.emit(user);
        // Trigger the browser password auto-save function
        // The types library for the API is broken atm, hence the ts-ignore annotations
        // https://developer.mozilla.org/en-US/docs/Web/API/PasswordCredential
        // https://golb.hplar.ch/2019/06/credential-management-api.html
        if ((window as any).PasswordCredential) {
          //@ts-ignore
          const c: any = new window.PasswordCredential({
            id: loginData.username,
            password: loginData.password,
            name: loginData.username,
          });
          //@ts-ignore
          navigator.credentials.store(c);
        }

        this.router.navigate(["/admin/profily"]);
      })
      .catch(err => {
        if (err.status === 401) {
          this.wrongPassword = true;
          this.changeDetectorRef.markForCheck();
        } else if (err.status === 429) {
          this.toastService.toast(
            "Přihlášení je dočasně vytížené. Zkuste to za chvíli.",
            "error",
          );
        } else {
          this.toastService.toast(
            "Neznámá chyba při přihlášení, prosím kontaktujte správce.",
            "error",
          );
        }
      });
  }
}
