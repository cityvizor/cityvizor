import { createFileRoute, Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { authPost, syncSession, useAuthMode } from "@/auth/auth-store";
import { AuthForm, AuthPage, PasswordLinkForm } from "@/auth/forms";
import { Field, Notice } from "@/components/ui/primitives";

export const Route = createFileRoute("/obnova-hesla")({
  component: PasswordReset,
});

function PasswordReset() {
  const token = useLocation({
    select: (location) =>
      new URLSearchParams(location.hash).get("token") ??
      new URLSearchParams(location.searchStr).get("token"),
  });
  const [sent, setSent] = useState(false);
  const mode = useAuthMode();
  return (
    <AuthPage title="Obnova hesla">
      {mode !== "session" ? (
        <>
          <Notice>
            Obnova hesla pro nové přihlášení je momentálně nedostupná.
          </Notice>
          <Link to="/login">Zpět na přihlášení</Link>
        </>
      ) : token !== null ? (
        <PasswordLinkForm
          key={token}
          token={token}
          accept={async ({ token, password }) => {
            await authPost("reset-password", { token, newPassword: password });
            await syncSession();
          }}
          submit="Uložit nové heslo"
          success="Heslo bylo změněno. Přihlaste se novým heslem."
          failure="Heslo se nepodařilo změnit. Pokud platnost odkazu vypršela, požádejte o nový."
        />
      ) : (
        <>
          <p>
            Obnova vyžaduje ověřený e-mail. Pokud ho zatím nemáte, obraťte se na
            správce. Po obnově se přihlásíte už jen do nové administrace.
          </p>
          {sent ? (
            <p role="status">
              Pokud je e-mail přiřazený k aktivovanému účtu, pošleme vám odkaz k
              obnově hesla.
            </p>
          ) : (
            <AuthForm
              submit="Poslat odkaz"
              failure="O odkaz se nepodařilo požádat. Zkuste to znovu."
              onSubmit={async (data) => {
                await authPost("request-password-reset", {
                  email: String(data.get("email")).trim(),
                });
                setSent(true);
              }}
            >
              <Field label="E-mail">
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                />
              </Field>
            </AuthForm>
          )}
          <Link to="/login">Zpět na přihlášení</Link>
        </>
      )}
    </AuthPage>
  );
}
