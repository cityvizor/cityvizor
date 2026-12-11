import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { selfAccount, updateSelfAccount } from "@/api/account";
import type { User } from "@/api/types";
import { queryClient } from "@/app/providers";
import { renew } from "@/auth/auth-store";
import {
  Button,
  ErrorMessage,
  Field,
  Notice,
} from "@/components/ui/primitives";
import { useDirty } from "@/shared/use-dirty";
import { DeleteUser } from "./delete-user";
import { Password } from "./password";

const selfAccountKey = (id: number) => ["self-account", id] as const;

export function SelfAccount({ id }: { id: number }) {
  const query = useQuery({
    queryKey: selfAccountKey(id),
    queryFn: ({ signal }) => selfAccount(id, signal),
  });
  return (
    <>
      <ErrorMessage error={query.error} />
      {query.data ? (
        <SelfAccountEditor account={query.data} />
      ) : query.isPending ? (
        <p>Načítám účet…</p>
      ) : null}
    </>
  );
}

function SelfAccountEditor({ account }: { account: User }) {
  const [draft, setDraft] = useState<Partial<Record<"name" | "email", string>>>(
    {},
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const [dialog, setDialog] = useState<"password" | "delete">();
  const name = draft.name ?? account.name ?? "";
  const email = draft.email ?? account.email ?? "";
  const nameChanged = name !== (account.name ?? "");
  const emailChanged = email !== (account.email ?? "");
  const dirty = nameChanged || emailChanged;
  useDirty(dirty);

  return (
    <>
      <h1>Můj účet</h1>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!dirty || busy) return;
          setBusy(true);
          setError(null);
          setSaved(false);
          try {
            const updated = await updateSelfAccount(account.id, {
              name: nameChanged ? name : undefined,
              email: emailChanged ? email : undefined,
            });
            const key = selfAccountKey(account.id);
            void queryClient.cancelQueries({ queryKey: key });
            queryClient.setQueryData(key, updated);
            setDraft({});
            setSaved(true);
            await renew();
          } catch (error) {
            setError(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="min-w-0" disabled={busy}>
          <section className="form-section">
            <h2>Údaje účtu</h2>
            <div className="grid">
              <Field label="Jméno">
                <input
                  value={name}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft((draft) => ({
                      ...draft,
                      name: value === (account.name ?? "") ? undefined : value,
                    }));
                  }}
                />
              </Field>
              <Field label="E-mail">
                <input
                  type="email"
                  value={email}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft((draft) => ({
                      ...draft,
                      email:
                        value === (account.email ?? "") ? undefined : value,
                    }));
                  }}
                />
              </Field>
            </div>
          </section>
          <ErrorMessage error={error} />
          {saved && !dirty && <Notice>Údaje účtu uloženy.</Notice>}
          <footer className="form-actions">
            <Button disabled={!dirty} onClick={() => setDraft({})}>
              Zahodit
            </Button>
            <Button variant="primary" type="submit" disabled={!dirty}>
              Uložit účet
            </Button>
          </footer>
        </fieldset>
      </form>
      <section className="card">
        <h2>Bezpečnost účtu</h2>
        <div className="toolbar">
          <Button disabled={busy} onClick={() => setDialog("password")}>
            Změnit heslo
          </Button>
          <Button
            disabled={busy}
            variant="danger"
            onClick={() => setDialog("delete")}
          >
            Smazat účet
          </Button>
        </div>
      </section>
      {dialog === "password" && (
        <Password
          user={account}
          selfService
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === "delete" && (
        <DeleteUser
          user={account}
          selfService
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}
