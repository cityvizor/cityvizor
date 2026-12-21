import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ApiError } from "@/api/http";
import { Button, ErrorMessage, Field } from "@/components/ui/primitives";
import { authPost } from "./auth-store";

export function AuthPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="login">
      <a className="brand" href="/">
        city<span>vizor</span>
      </a>
      <div className="card">
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function authError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 429)
      return "Příliš mnoho pokusů. Zkuste to za chvíli.";
    if (error.status === 409 && error.code === "FACTOR_BUSY")
      return "Pro účet právě probíhá jiná operace. Zkuste to za chvíli.";
    if (error.status === 0)
      return "Spojení se serverem se nezdařilo. Zkuste to znovu.";
  }
  return fallback;
}

export function AuthForm({
  children,
  submit,
  onSubmit,
  failure,
  secondary,
  disabled,
}: {
  children: ReactNode;
  submit: string;
  onSubmit: (data: FormData) => Promise<void>;
  failure: string;
  secondary?: ReactNode;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit(data);
    } catch (error) {
      setError(new Error(authError(error, failure)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={handleSubmit}>
      <fieldset disabled={busy || disabled}>
        {children}
        <ErrorMessage error={error} />
        <div className="toolbar">
          <Button type="submit" variant="primary">
            {submit}
          </Button>
          {secondary}
        </div>
      </fieldset>
    </form>
  );
}

export function VerificationForm({
  onVerified,
  onBack,
  allowBackup = true,
}: {
  onVerified: () => void | Promise<void>;
  onBack?: () => void;
  allowBackup?: boolean;
}) {
  const [backup, setBackup] = useState(false);
  return (
    <>
      <AuthForm
        key={String(backup)}
        submit="Ověřit kód"
        failure="Kód se nepodařilo ověřit. Zkontrolujte ho nebo začněte nové přihlášení."
        onSubmit={async (data) => {
          await authPost(
            "two-factor/" + (backup ? "verify-backup-code" : "verify-totp"),
            {
              code: String(data.get("code")).trim(),
            },
          );
          await onVerified();
        }}
      >
        <Field label={backup ? "Záložní kód" : "Kód z ověřovací aplikace"}>
          <input
            required
            name="code"
            autoComplete="one-time-code"
            inputMode={backup ? "text" : "numeric"}
            pattern={backup ? undefined : "[0-9]{6}"}
          />
        </Field>
      </AuthForm>
      <div className="toolbar">
        {allowBackup && (
          <Button onClick={() => setBackup(!backup)}>
            {backup ? "Použít aplikaci" : "Použít záložní kód"}
          </Button>
        )}
        {onBack && <Button onClick={onBack}>Zpět</Button>}
      </div>
    </>
  );
}

export function PasswordLinkForm({
  token,
  accept,
  success,
  failure,
  submit,
}: {
  token: string;
  accept: (body: { token: string; password: string }) => Promise<unknown>;
  success: string;
  failure: string;
  submit: string;
}) {
  const [done, setDone] = useState(false);
  return (
    <>
      {done ? (
        <p role="status">{success}</p>
      ) : token ? (
        <AuthForm
          submit={submit}
          failure={failure}
          onSubmit={async (data) => {
            await accept({ token, password: String(data.get("password")) });
            setDone(true);
          }}
        >
          <p>Použijte 12 až 128 znaků.</p>
          <Field label="Nové heslo">
            <input
              type="password"
              autoComplete="new-password"
              name="password"
              minLength={12}
              maxLength={128}
              required
            />
          </Field>
        </AuthForm>
      ) : (
        <p role="alert">V odkazu chybí kód. Otevřete celý odkaz z e-mailu.</p>
      )}
      <Link to="/login">Zpět na přihlášení</Link>
    </>
  );
}
