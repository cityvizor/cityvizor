import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { User } from "@/api/types";
import { user, assignments, profiles } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { ApiError, request, json } from "@/api/http";
import { queryClient } from "@/app/providers";
import { logout, refreshAuth, useIdentity } from "@/auth/auth-store";
import { useDirty } from "@/shared/use-dirty";
import {
  Button,
  Confirm,
  Field,
  Notice,
  ErrorMessage,
} from "@/components/ui/primitives";
import { ProfileSelector } from "./profile-selector";
import { DeleteUser } from "./delete-user";
import { InvitationCard } from "./invitation";
export function UserDetail({ id }: { id: number }) {
  const query = useQuery({
    queryKey: keys.user(id),
    queryFn: ({ signal }) => user(id, signal),
  });
  const assigned = useQuery({
    queryKey: keys.assignments(id),
    queryFn: ({ signal }) => assignments(id, signal),
  });
  if (query.error || assigned.error)
    return <ErrorMessage error={query.error || assigned.error} />;
  if (!query.data || !assigned.data) return <p>Načítám účet a přiřazení…</p>;
  return (
    <UserEditor
      key={query.data.login}
      initial={query.data}
      assigned={assigned.data}
    />
  );
}

function UserEditor({
  initial,
  assigned,
}: {
  initial: User;
  assigned: number[];
}) {
  const id = initial.id;
  const identity = useIdentity();

  const [draft, setDraft] = useState({
      login: initial.login,
      name: initial.name || "",
      email: initial.email || "",
      role: initial.role || "",
    }),
    [ids, setIds] = useState<number[]>(assigned),
    [baseline, setBaseline] = useState(JSON.stringify([draft, ids])),
    [selecting, setSelecting] = useState(false),
    [changingStatus, setChangingStatus] = useState(false),
    [deleting, setDeleting] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(),
    [message, setMessage] = useState("");
  const dirty = JSON.stringify([draft, ids]) !== baseline;
  useDirty(dirty);
  const available = useQuery({
    queryKey: keys.profiles,
    queryFn: ({ signal }) => profiles(signal),
  });
  return (
    <>
      <Link to="/admin/spravci">Správci</Link>
      <h1>{initial.name || initial.login}</h1>
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          setMessage("");
          const managedProfiles = draft.role === "admin" ? [] : ids;
          try {
            await request(
              "/api/admin/users/" + id,
              json("PATCH", {
                name: draft.name || null,
                email: draft.email || null,
                ...(draft.role ? { role: draft.role } : {}),
                managedProfiles,
              }),
              "text",
            );
            if (
              identity?.id === id &&
              draft.role &&
              !identity.roles.includes(draft.role)
            ) {
              setIds(managedProfiles);
              setBaseline(JSON.stringify([draft, managedProfiles]));
              setMessage("Údaje a přiřazení uloženy.");
              await refreshAuth(true);
              return;
            }
            const [saved, savedIds] = await Promise.all([
              user(id),
              assignments(id),
            ]);
            if (
              saved.login !== draft.login ||
              (saved.name || "") !== draft.name ||
              (saved.email || "") !== draft.email ||
              (draft.role && saved.role !== draft.role) ||
              JSON.stringify([...savedIds].sort((a, b) => a - b)) !==
                JSON.stringify([...managedProfiles].sort((a, b) => a - b))
            )
              throw new Error(
                "Znovu načtené údaje neodpovídají zamýšlenému návrhu.",
              );
            queryClient.setQueryData(keys.user(id), saved);
            queryClient.setQueryData(keys.assignments(id), savedIds);
            const next = {
              login: saved.login,
              name: saved.name || "",
              email: saved.email || "",
              role: saved.role || "",
            };
            setDraft(next);
            setIds(savedIds);
            setBaseline(JSON.stringify([next, savedIds]));
            setMessage("Údaje a přiřazení uloženy a znovu načteny.");
            await queryClient.invalidateQueries({ queryKey: keys.users });
            if (identity?.id === id) await refreshAuth(true);
          } catch (e) {
            setError(e);
          } finally {
            await queryClient.invalidateQueries({
              queryKey: ["profile-managers"],
            });
            setBusy(false);
          }
        }}
      >
        <fieldset className="min-w-0" disabled={busy}>
          <section className="form-section">
            <h3>Údaje účtu</h3>
            <div className="grid">
              {(["login", "name", "email"] as const).map((key, i) => (
                <Field
                  key={key}
                  label={["Login", "Jméno", "Kontaktní e-mail"][i]}
                >
                  <input
                    readOnly={key === "login"}
                    type={key === "email" ? "email" : "text"}
                    value={draft[key]}
                    onChange={(e) =>
                      setDraft((v) => ({ ...v, [key]: e.target.value }))
                    }
                  />
                </Field>
              ))}
            </div>
          </section>
          <section className="form-section">
            <h3>Role a přístupy</h3>
            <div className="grid">
              <Field label="Role">
                <select
                  value={draft.role}
                  onChange={(e) =>
                    setDraft((v) => ({ ...v, role: e.target.value }))
                  }
                >
                  {!initial.role && (
                    <option value="">Bez role (současný stav)</option>
                  )}
                  <option value="admin">Administrátor</option>
                  <option value="profile-admin">Správce profilů</option>
                </select>
              </Field>
            </div>
            {draft.role === "profile-admin" && (
              <>
                <h3>Spravované profily</h3>
                <p>Spravované profily: {ids.length}</p>
                <Button onClick={() => setSelecting(true)}>
                  Vybrat profily
                </Button>
              </>
            )}
          </section>
          <ErrorMessage error={error || available.error} />
          {message && <Notice>{message}</Notice>}
          <footer className="form-actions">
            <span>{dirty ? "Neuložené změny" : "Všechny změny uložené"}</span>
            <Button
              disabled={busy}
              onClick={() => {
                const [saved, savedIds] = JSON.parse(baseline) as [
                  typeof draft,
                  number[],
                ];
                setDraft(saved);
                setIds(savedIds);
              }}
            >
              Zahodit
            </Button>
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !dirty || !draft.login}
            >
              Uložit účet
            </Button>
          </footer>
        </fieldset>
      </form>
      <section className="card">
        <h2>Bezpečnost účtu</h2>
        {initial.disabledAt && <Notice>Účet je deaktivovaný.</Notice>}
        <div className="toolbar">
          <Button onClick={() => setChangingStatus(true)}>
            {initial.disabledAt ? "Obnovit přístup" : "Deaktivovat účet"}
          </Button>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            Smazat účet
          </Button>
        </div>
      </section>
      {!initial.disabledAt &&
        (initial.canInvite || initial.canRecover) &&
        (initial.role === "admin" || initial.role === "profile-admin") && (
          <InvitationCard key={id} user={initial} disabled={dirty || busy} />
        )}
      {selecting && (
        <ProfileSelector
          profiles={available.data || []}
          ids={ids}
          onChange={setIds}
          onClose={() => setSelecting(false)}
        />
      )}{" "}
      {deleting && (
        <DeleteUser user={initial} onClose={() => setDeleting(false)} />
      )}
      {changingStatus && (
        <Confirm
          title={
            initial.disabledAt ? "Obnovit přístup k účtu?" : "Deaktivovat účet?"
          }
          description={
            initial.disabledAt
              ? "Správce se bude moci znovu přihlásit se stávajícími údaji."
              : "Přihlášení a aktivní relace skončí. Účet i přiřazení profilů se zachovají."
          }
          actionLabel={initial.disabledAt ? "Obnovit přístup" : "Deaktivovat"}
          onClose={() => setChangingStatus(false)}
          onConfirm={async () => {
            const disabled = !initial.disabledAt;
            try {
              await request(
                "/api/admin/users/" + id + "/status",
                json("PATCH", { disabled }),
                "text",
              );
            } catch (error) {
              if (error instanceof ApiError && error.code === "LAST_ADMIN")
                throw new Error(
                  "Alespoň jeden globální admin s funkčním přihlášením musí zůstat aktivní.",
                  { cause: error },
                );
              if (error instanceof ApiError && error.code === "ACCOUNT_BUSY")
                throw new Error(
                  "S účtem právě probíhá jiná operace. Zkuste to za chvíli.",
                  { cause: error },
                );
              throw error;
            }
            if (disabled && identity?.id === id) {
              await logout();
              return;
            }
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: keys.user(id) }),
              queryClient.invalidateQueries({ queryKey: keys.users }),
              queryClient.invalidateQueries({ queryKey: keys.invitation(id) }),
            ]);
          }}
        />
      )}
    </>
  );
}
