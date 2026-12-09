import { useNavigate } from "@tanstack/react-router";
import type { User } from "@/api/types";
import { users } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { request, json } from "@/api/http";
import { queryClient } from "@/app/providers";
import { Confirm } from "@/components/ui/primitives";
import { logout, useIdentity } from "@/auth/auth-store";
export function DeleteUser({
  user: account,
  onClose,
}: {
  user: User;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const identity = useIdentity();
  return (
    <Confirm
      title={"Smazat účet " + account.login + "?"}
      description="Smazání účtu ukončí jeho přístup do administrace a zachová data profilů. Operaci nelze vrátit."
      onClose={onClose}
      onConfirm={async () => {
        await request("/api/admin/users/" + account.id, json("DELETE"), "text");
        if (identity?.id === account.id) {
          logout();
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
    />
  );
}
