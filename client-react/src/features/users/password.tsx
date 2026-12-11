import { useState } from "react";
import type { User } from "@/api/types";
import { request, json } from "@/api/http";
import { updateSelfPassword } from "@/api/account";
import { logout, useIdentity } from "@/auth/auth-store";
import { Button, Field, Modal, ErrorMessage } from "@/components/ui/primitives";
import { toast } from "sonner";
export function Password({
  user,
  selfService = false,
  onClose,
}: {
  user: User;
  selfService?: boolean;
  onClose: () => void;
}) {
  const identity = useIdentity();
  const [currentPassword, setCurrentPassword] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  return (
    <Modal
      title={"Nastavit heslo · " + user.login}
      open
      onClose={onClose}
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!password || password !== confirm) {
            setError(new Error("Hesla se musí shodovat."));
            return;
          }
          setBusy(true);
          try {
            if (selfService)
              await updateSelfPassword(user.id, currentPassword, password);
            else
              await request(
                "/api/admin/users/" + user.id,
                json("PATCH", { password }),
                "text",
              );
            toast.success("Heslo bylo nastaveno.");
            setPassword("");
            setConfirm("");
            onClose();
            if (identity?.id === user.id) logout();
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        {selfService && (
          <Field label="Současné heslo">
            <input
              required
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
        )}
        <Field label="Nové heslo">
          <input
            required
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field
          label="Potvrzení hesla"
          error={
            confirm && password !== confirm ? "Hesla se neshodují." : undefined
          }
        >
          <input
            required
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <ErrorMessage error={error} />
        <footer>
          <Button disabled={busy} onClick={onClose}>
            Zrušit
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={
              busy ||
              (selfService && !currentPassword) ||
              !password ||
              password !== confirm
            }
          >
            Uložit heslo
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
