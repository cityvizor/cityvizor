import { flushSync } from "react-dom";
import { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { User } from "@/api/types";
import { keys } from "@/api/query-keys";
import { request, create } from "@/api/http";
import { queryClient } from "@/app/providers";
import { useDirty } from "@/shared/use-dirty";
import {
  Button,
  Field,
  Modal,
  Notice,
  ErrorMessage,
} from "@/components/ui/primitives";
export function CreateUser({ onClose }: { onClose: () => void }) {
  const [login, setLogin] = useState(""),
    [email, setEmail] = useState(""),
    [busy, setBusy] = useState(false),
    [collision, setCollision] = useState<boolean | undefined>(),
    [checking, setChecking] = useState(false),
    [error, setError] = useState<unknown>();
  const navigate = useNavigate();
  useDirty(!!login || !!email);
  useEffect(() => {
    if (!login.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void request<boolean>(
        "/api/admin/users/check-login/" + encodeURIComponent(login.trim()),
        { signal: controller.signal },
      )
        .then((v) => {
          if (!controller.signal.aborted) setCollision(v);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e);
        })
        .finally(() => {
          if (!controller.signal.aborted) setChecking(false);
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [login]);
  function close() {
    if ((!login && !email) || confirm("Zahodit rozepsaný účet?")) onClose();
  }
  return (
    <Modal title="Nový účet" open onClose={close} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const saved = await create<User>("users", {
              login: login.trim(),
              email: email.trim() || null,
            });
            await queryClient.invalidateQueries({ queryKey: keys.users });
            flushSync(onClose);
            void navigate({
              to: "/admin/spravci/$userId",
              params: { userId: String(saved.id) },
            });
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Login">
          <input
            required
            value={login}
            onChange={(e) => {
              setLogin(e.target.value);
              setCollision(undefined);
              setError(null);
              setChecking(!!e.target.value.trim());
            }}
          />
        </Field>
        {checking ? (
          <p role="status">Ověřuji login…</p>
        ) : collision === true ? (
          <p role="alert">Login je již obsazený.</p>
        ) : collision === false ? (
          <p>Login je volný.</p>
        ) : null}
        <Field label="E-mail (nepovinný)">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Notice>
          Založení neposílá pozvánku. Roli, profily a heslo nastavíte následně.
        </Notice>
        <ErrorMessage error={error} />
        <footer>
          <Button disabled={busy} onClick={close}>
            Zrušit
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={busy || checking || collision === true || !login.trim()}
          >
            Vytvořit účet
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
