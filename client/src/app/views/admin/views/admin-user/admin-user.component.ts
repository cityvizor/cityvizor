import {
  ChangeDetectorRef,
  Component,
  OnInit,
  TemplateRef,
  OnDestroy,
  inject,
  signal,
  ChangeDetectionStrategy,
} from "@angular/core";
import { map, distinctUntilChanged } from "rxjs/operators";
import { ActivatedRoute, Router } from "@angular/router";
import {
  AdminService,
  isLastAdminConflict,
  LAST_ADMIN_MESSAGE,
} from "app/services/admin.service";
import { FeatureFlagsService } from "app/services/feature-flags.service";
import { AuthService } from "app/services/auth.service";
import { User, Profile } from "app/schema";
import { BsModalService, BsModalRef } from "ngx-bootstrap/modal";
import { NgForm, FormsModule } from "@angular/forms";
import { ToastService } from "app/services/toast.service";
import { ManagedProfilesSelectorComponent } from "../../components/managed-profiles-selector/managed-profiles-selector.component";
import { TranslatePipe } from "@ngx-translate/core";

@Component({
  selector: "admin-user",
  templateUrl: "./admin-user.component.html",
  styleUrls: ["./admin-user.component.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, ManagedProfilesSelectorComponent, TranslatePipe],
})
export class AdminUserComponent implements OnInit, OnDestroy {
  private readonly changeDetectorRef = inject(ChangeDetectorRef);

  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly reactAdmin = inject(FeatureFlagsService).isEnabled("react-admin");
  private adminService = inject(AdminService);
  private authService = inject(AuthService);
  private modalService = inject(BsModalService);
  private toastService = inject(ToastService);

  user: User;

  managedProfiles: Profile["id"][];

  modalRef: BsModalRef;
  readonly saveError = signal<string | null>(null);

  ngOnInit() {
    this.route.params
      .pipe(
        map(params => Number(params["user"])),
        distinctUntilChanged(),
      )
      .subscribe(userId => this.loadUser(userId));
  }

  ngOnDestroy() {
    if (this.modalRef) this.modalRef?.hide();
  }

  async loadUser(userId: number) {
    this.saveError.set(null);
    this.user = await this.adminService.getUser(userId);
    this.managedProfiles = await this.adminService.getUserProfiles(userId);

    this.changeDetectorRef.markForCheck();
  }

  async saveUser(form: NgForm) {
    this.saveError.set(null);
    const userId = this.user.id;
    const changes = {
      ...form.value,
      managedProfiles: this.managedProfiles,
    };
    try {
      await this.adminService.saveUser(userId, changes);
    } catch (error) {
      this.saveError.set(
        isLastAdminConflict(error)
          ? LAST_ADMIN_MESSAGE
          : "Uložení účtu se nepodařilo potvrdit.",
      );
      return;
    }
    this.toastService.toast("Uloženo.", "notice");
    if (this.authService.user.id === userId) {
      await this.authService.renewToken();
      if (!this.authService.logged) return;
      if (changes.role !== this.authService.ROLE_FULL_ADMIN) {
        await this.router.navigate(["/admin/profily"]);
        return;
      }
    }
    await this.loadUser(userId);
  }

  openModal(template: TemplateRef<any>) {
    if (this.modalRef) this.modalRef?.hide();
    this.modalRef = this.modalService.show(template, { class: "modal-lg" });
  }

  closeModal() {
    if (this.modalRef) this.modalRef?.hide();
  }
}
