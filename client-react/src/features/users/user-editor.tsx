import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { User } from "@/api/types";
import { user, assignments, profiles } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { request, json } from "@/api/http";
import { queryClient } from "@/app/providers";
import { renew, useIdentity } from "@/auth/auth-store";
import { useDirty } from "@/shared/use-dirty";
import {
  Button,
  Field,
  Notice,
  ErrorMessage,
} from "@/components/ui/primitives";
import { ProfileSelector } from "./profile-selector";
import { Password } from "./password";
import { DeleteUser } from "./delete-user";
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
  return <UserEditor initial={query.data} assigned={assigned.data} />;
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
    [password, setPassword] = useState(false),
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
                login: draft.login.trim(),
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
              const next = { ...draft, login: draft.login.trim() };
              setDraft(next);
              setIds(managedProfiles);
              setBaseline(JSON.stringify([next, managedProfiles]));
              setMessage("Údaje a přiřazení uloženy.");
              await renew({ expectedRole: draft.role });
              return;
            }
            const [saved, savedIds] = await Promise.all([
              user(id),
              assignments(id),
            ]);
            if (
              saved.login !== draft.login.trim() ||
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
            if (identity?.id === id) await renew();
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
                <Field key={key} label={["Login", "Jméno", "E-mail"][i]}>
                  <input
                    required={key === "login"}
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
              disabled={busy || !dirty || !draft.login.trim()}
            >
              Uložit účet
            </Button>
          </footer>
        </fieldset>
      </form>
      <section className="card">
        <h2>Bezpečnost účtu</h2>
        <div className="toolbar">
          <Button onClick={() => setPassword(true)}>Nastavit heslo</Button>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            Smazat účet
          </Button>
        </div>
      </section>
      {selecting && (
        <ProfileSelector
          profiles={available.data || []}
          ids={ids}
          onChange={setIds}
          onClose={() => setSelecting(false)}
        />
      )}{" "}
      {password && (
        <Password user={initial} onClose={() => setPassword(false)} />
      )}{" "}
      {deleting && (
        <DeleteUser user={initial} onClose={() => setDeleting(false)} />
      )}
    </>
  );
}
