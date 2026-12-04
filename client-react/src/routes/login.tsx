import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { login, useIdentity, hasAccess, logout } from "@/auth/auth-store";
import {
  Button,
  Field,
  ErrorMessage,
  Notice,
} from "@/components/ui/primitives";
export const Route = createFileRoute("/login")({ component: Login });
const schema = z.object({
  username: z.string().min(1, "Zadejte login."),
  password: z.string().min(1, "Zadejte heslo."),
});
function Login() {
  const identity = useIdentity();
  const [error, setError] = useState<unknown>();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { username: "", password: "" },
  });
  if (identity && hasAccess()) return <Navigate to="/admin" replace />;
  return (
    <main className="login">
      <a className="brand" href="/">
        city<span>vizor</span>
      </a>
      <div className="card">
        <h1>Přihlášení do administrace</h1>
        <p className="muted">Použijte svůj současný účet Cityvizoru.</p>
        {identity ? (
          <>
            <Notice>Tento účet nemá administrační roli.</Notice>
            <Button onClick={logout}>Odhlásit</Button>
          </>
        ) : (
          <form
            onSubmit={form.handleSubmit(async (values) => {
              setError(null);
              try {
                await login(values.username, values.password);
              } catch (e) {
                setError(e);
              }
            })}
          >
            <Field
              label="Login"
              error={form.formState.errors.username?.message}
            >
              <input autoComplete="username" {...form.register("username")} />
            </Field>
            <Field
              label="Heslo"
              error={form.formState.errors.password?.message}
            >
              <input
                type="password"
                autoComplete="current-password"
                {...form.register("password")}
              />
            </Field>
            <ErrorMessage error={error} />
            <Button
              variant="primary"
              type="submit"
              disabled={form.formState.isSubmitting}
            >
              Přihlásit se
            </Button>
          </form>
        )}
      </div>
      <a href="/login">Původní přihlášení</a>
    </main>
  );
}
