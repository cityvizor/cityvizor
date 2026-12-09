import {
  Component,
  Input,
  Output,
  EventEmitter,
  inject,
  signal,
  ChangeDetectionStrategy,
} from "@angular/core";
import { User } from "app/schema";
import { FormsModule } from "@angular/forms";
import { HttpErrorResponse } from "@angular/common/http";
import { ToastService } from "app/services/toast.service";
import { AdminService } from "app/services/admin.service";
import { AuthService } from "app/services/auth.service";

const maxPasswordBytes = 72;
const utf8 = new TextEncoder();

@Component({
  selector: "user-set-password-modal",
  templateUrl: "./user-set-password-modal.component.html",
  styleUrls: ["./user-set-password-modal.component.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule],
})
export class UserSetPasswordModalComponent {
  private adminService = inject(AdminService);
  private authService = inject(AuthService);
  private toastService = inject(ToastService);

  @Input() user: User;

  password = "";
  confirmation = "";
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);

  get passwordMatch(): boolean | null {
    return this.password && this.confirmation
      ? this.password === this.confirmation
      : null;
  }

  get passwordTooLong(): boolean {
    return utf8.encode(this.password).length > maxPasswordBytes;
  }

  @Output() close = new EventEmitter<boolean>();

  async saveUser() {
    if (!this.passwordMatch || this.passwordTooLong || this.saving()) return;
    const userId = this.user.id;
    const ownPassword = this.authService.user.id === userId;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      await this.adminService.saveUser(userId, { password: this.password });
    } catch (error) {
      this.saveError.set(
        error instanceof HttpErrorResponse && error.status === 400
          ? "Server heslo odmítl. Zkontrolujte zadané heslo."
          : "Uložení hesla se nepodařilo potvrdit.",
      );
      return;
    } finally {
      this.saving.set(false);
    }
    if (ownPassword) {
      this.close.emit(false);
      this.authService.refreshState();
      if (this.authService.user.id === userId) this.authService.logout();
      this.toastService.toast(
        "Heslo bylo uloženo. Přihlaste se novým heslem.",
        "notice",
      );
      return;
    }
    this.toastService.toast("Uloženo.", "notice");
    this.close.emit(true);
  }
}
