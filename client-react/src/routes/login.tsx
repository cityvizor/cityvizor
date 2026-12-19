import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ApiError, json, request } from "@/api/http";
import { toast } from "sonner";
import {
  finishSessionChange,
  hasAccess,
  login,
  logout,
  refreshAuth,
  useAuthMode,
  useIdentity,
} from "@/auth/auth-store";
import { AuthForm, AuthPage, VerificationForm } from "@/auth/forms";
import { Button, Field, Notice } from "@/components/ui/primitives";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  const identity = useIdentity();
  const mode = useAuthMode();
  const currentPassword = useRef<HTMLInputElement>(null);
  const [upgrade, setUpgrade] = useState(false);
  const [verify, setVerify] = useState(false);
  if (identity && hasAccess()) return <Navigate to="/admin" replace />;

  return (
    <AuthPage title="Přihlášení do administrace">
      {mode === "unavailable" ? (
        <>
          <Notice>Přihlášení je momentálně nedostupné.</Notice>
          <Button onClick={() => void refreshAuth(true)}>Zkusit znovu</Button>
        </>
      ) : identity ? (
        <>
          <Notice>Tento účet nemá administrační roli.</Notice>
          <Button
            onClick={() =>
              void logout().catch(() => toast.error("Odhlášení se nepodařilo."))
            }
          >
            Odhlásit
          </Button>
        </>
      ) : verify ? (
        <VerificationForm
          onVerified={finishSessionChange}
          onBack={() => setVerify(false)}
        />
      ) : (
        <>
          <AuthForm
            key={mode}
            submit={upgrade ? "Nastavit nové heslo" : "Přihlásit se"}
            secondary={
              upgrade && <Button onClick={() => setUpgrade(false)}>Zpět</Button>
            }
            failure="Zkontrolujte uživatelské jméno nebo e-mail a heslo."
            onSubmit={async (data) => {
              const username = String(data.get("username"));
              const password = String(data.get("password"));
              if (upgrade) {
                await request(
                  "/api/account/upgrade-password",
                  json("POST", {
                    username,
                    currentPassword: password,
                    password: data.get("newPassword"),
                  }),
                  "text",
                );
                if (currentPassword.current) currentPassword.current.value = "";
                setUpgrade(false);
                toast.success("Heslo bylo změněno. Přihlaste se novým heslem.");
                return;
              }
              try {
                setVerify((await login(username, password)) === "mfa");
              } catch (error) {
                if (!(
                  error instanceof ApiError &&
                  error.code === "LEGACY_PASSWORD_CHANGE"
                ))
                  throw error;
                setUpgrade(true);
              }
            }}
          >
            <Field label="Uživatelské jméno nebo e-mail">
              <input
                name="username"
                type="text"
                autoComplete="username"
                required
              />
            </Field>
            <Field label="Heslo">
              <input
                ref={currentPassword}
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            {upgrade && (
              <>
                <Notice>
                  Staré přihlášení ověřuje jen prvních 72 bajtů hesla. Zvolte
                  nové heslo o délce 12 až 128 znaků. Po změně se přihlásíte už
                  jen do nové administrace.
                </Notice>
                <Field label="Nové heslo">
                  <input
                    type="password"
                    name="newPassword"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </Field>
              </>
            )}
          </AuthForm>
          <Link to="/obnova-hesla">Zapomenuté heslo</Link>
          <a href="/login">Původní přihlášení</a>
        </>
      )}
    </AuthPage>
  );
}
