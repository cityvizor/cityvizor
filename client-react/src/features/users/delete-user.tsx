import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { User } from "@/api/types";
import { users } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { request, json } from "@/api/http";
import { deleteSelfAccount } from "@/api/account";
import { queryClient } from "@/app/providers";
import { Confirm, Field } from "@/components/ui/primitives";
import { finishSelfDeletion, logout, useIdentity } from "@/auth/auth-store";
export function DeleteUser({
  user: account,
  selfService = false,
  onClose,
}: {
  user: User;
  selfService?: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const identity = useIdentity();
  const [currentPassword, setCurrentPassword] = useState("");
  return (
    <Confirm
      title={"Smazat účet " + account.login + "?"}
      description="Smazání účtu ukončí jeho přístup do administrace a zachová data profilů. Operaci nelze vrátit."
      onClose={onClose}
      confirmDisabled={selfService && !currentPassword}
      onConfirm={async () => {
        if (selfService) await deleteSelfAccount(account.id, currentPassword);
        else
          await request(
            "/api/admin/users/" + account.id,
            json("DELETE"),
            "text",
          );
        if (identity?.id === account.id) {
          if (selfService) await finishSelfDeletion(account.id);
          else await logout();
          await navigate({ to: "/login", replace: true, ignoreBlocker: true });
          return;
        }
        const list = await users();
        queryClient.setQueryData(keys.users, list);
        if (list.some((x) => x.id === account.id))
          throw new Error("Účet je stále přítomen. Smazání nebylo potvrzeno.");
        queryClient.removeQueries({ queryKey: keys.user(account.id) });
        await queryClient.invalidateQueries({ queryKey: ["profile-managers"] });
        void navigate({ to: "/admin/spravci", ignoreBlocker: true });
      }}
    >
      {selfService && (
        <Field label="Současné heslo">
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </Field>
      )}
    </Confirm>
  );
}
