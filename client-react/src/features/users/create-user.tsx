import { flushSync } from "react-dom";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { profiles } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { request, json } from "@/api/http";
import { queryClient } from "@/app/providers";
import { useDirty } from "@/shared/use-dirty";
import { AuthForm } from "@/auth/forms";
import {
  Button,
  Field,
  Modal,
  Notice,
  ErrorMessage,
} from "@/components/ui/primitives";
import { ProfileSelector } from "./profile-selector";

export function CreateUser({ onClose }: { onClose: () => void }) {
  const [role, setRole] = useState("profile-admin");
  const [ids, setIds] = useState<number[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [edited, setEdited] = useState(false);
  const dirty = edited || ids.length > 0;
  useDirty(dirty);
  const navigate = useNavigate();
  const available = useQuery({
    queryKey: keys.profiles,
    queryFn: ({ signal }) => profiles(signal),
  });
  function close() {
    if (!dirty || confirm("Zahodit rozepsanou pozvánku?")) onClose();
  }
  return (
    <>
      <Modal title="Pozvat správce" open onClose={close} busy={busy}>
        <AuthForm
          submit="Odeslat pozvánku"
          failure="Pozvánku se nepodařilo vytvořit. Zkontrolujte seznam účtů a zadaný e-mail."
          secondary={<Button onClick={close}>Zrušit</Button>}
          onSubmit={async (data) => {
            setBusy(true);
            try {
              const { userId } = await request<{ userId: number }>(
                "/api/admin/users/invitations",
                json("POST", {
                  name: data.get("name"),
                  email: data.get("email"),
                  role,
                  managedProfiles: role === "admin" ? [] : ids,
                }),
              );
              await queryClient.invalidateQueries({ queryKey: keys.users });
              flushSync(onClose);
              void navigate({
                to: "/admin/spravci/$userId",
                params: { userId: String(userId) },
              });
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Jméno">
            <input name="name" onChange={() => setEdited(true)} />
          </Field>
          <Field label="E-mail">
            <input
              required
              type="email"
              name="email"
              maxLength={254}
              onChange={() => setEdited(true)}
            />
          </Field>
          <Field label="Role">
            <select
              value={role}
              onChange={(e) => {
                setEdited(true);
                setRole(e.target.value);
              }}
            >
              <option value="profile-admin">Správce profilů</option>
              <option value="admin">Administrátor</option>
            </select>
          </Field>
          {role === "profile-admin" && (
            <Button onClick={() => setSelecting(true)}>
              Vybrat profily ({ids.length})
            </Button>
          )}
          <ErrorMessage error={available.error} />
          <Notice>
            Správce si nastaví heslo z pozvánky. Přístup získá pouze do nové
            administrace.
          </Notice>
        </AuthForm>
      </Modal>
      {selecting && (
        <ProfileSelector
          profiles={available.data || []}
          ids={ids}
          onChange={setIds}
          onClose={() => setSelecting(false)}
        />
      )}
    </>
  );
}
