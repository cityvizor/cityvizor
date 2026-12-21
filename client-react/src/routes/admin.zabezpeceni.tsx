import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { request, json } from "@/api/http";
import {
  authPost,
  syncSession,
  finishSessionChange,
  useIdentity,
} from "@/auth/auth-store";
import { AuthForm, VerificationForm } from "@/auth/forms";
import { Button, Field, Notice } from "@/components/ui/primitives";

export const Route = createFileRoute("/admin/zabezpeceni")({
  component: Security,
});

function Security() {
  const identity = useIdentity();
  return (
    <>
      <h1>Zabezpečení účtu</h1>
      <section className="card">
        <h2>Obnova hesla</h2>
        {identity?.email ? (
          <p>Ověřený e-mail pro obnovu hesla je {identity.email}.</p>
        ) : (
          <RecoveryEmail />
        )}
      </section>
      <section className="card">
        <h2>Druhý faktor</h2>
        {!identity?.mfaEnabled && (
          <Notice>
            Po zapnutí druhého faktoru se tímto účtem už nepřihlásíte do původní
            administrace.
          </Notice>
        )}
        <FactorSettings
          enabled={identity?.mfaEnabled === true}
          onEnabled={finishSessionChange}
        />
      </section>
      <section className="card">
        <h2>Změna hesla</h2>
        <Notice>
          Změna hesla vás odhlásí na všech zařízeních. Dál se přihlásíte už jen
          do nové administrace.
        </Notice>
        <AuthForm
          submit="Změnit heslo"
          failure="Heslo se nepodařilo změnit. Zkontrolujte současné heslo."
          onSubmit={async (data) => {
            await authPost("change-password", Object.fromEntries(data));
            await syncSession();
          }}
        >
          <Field label="Současné heslo">
            <input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          <Field label="Nové heslo (12 až 128 znaků)">
            <input
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </Field>
        </AuthForm>
      </section>
    </>
  );
}

function RecoveryEmail() {
  const [sent, setSent] = useState(false);
  return (
    <AuthForm
      key={String(sent)}
      submit={sent ? "Ověřit kód" : "Poslat ověřovací kód"}
      failure="E-mail se nepodařilo ověřit. Zkontrolujte údaje a zda adresu už nepoužívá jiný účet."
      onSubmit={async (data) => {
        await request(
          "/api/account/recovery-email",
          json("POST", Object.fromEntries(data)),
          "text",
        );
        if (sent) await syncSession();
        else setSent(true);
      }}
      secondary={
        sent && (
          <Button onClick={() => setSent(false)}>Zadat jinou adresu</Button>
        )
      }
    >
      {sent ? (
        <Field label="Kód z e-mailu (platí 15 minut)">
          <input
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{8}"
            required
          />
        </Field>
      ) : (
        <>
          <p>
            Pro obnovu zapomenutého hesla si ověřte vlastní e-mailovou adresu.
          </p>
          <Field label="E-mail">
            <input type="email" name="email" required />
          </Field>
          <Field label="Současné heslo">
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
            />
          </Field>
        </>
      )}
    </AuthForm>
  );
}

type FactorSetup = { totpURI: string; backupCodes?: string[] };
type Operation = "enable" | "rotate-totp" | "generate-backup-codes";

function FactorSettings({
  enabled,
  onEnabled,
}: {
  enabled: boolean;
  onEnabled: () => void | Promise<void>;
}) {
  const [operation, setOperation] = useState<Operation>();
  const [setup, setSetup] = useState<FactorSetup>();
  const [codes, setCodes] = useState<string[]>();
  const path = "two-factor/";
  const reset = () => {
    setOperation(undefined);
    setSetup(undefined);
  };
  if (codes)
    return (
      <>
        <Notice>
          Uložte záložní kódy na bezpečném místě. Každý lze použít jen jednou.
        </Notice>
        <ul>
          {codes.map((code) => (
            <li key={code}>
              <code>{code}</code>
            </li>
          ))}
        </ul>
        <Button onClick={() => setCodes(undefined)}>Kódy mám uložené</Button>
      </>
    );
  if (setup) {
    const key = new URL(setup.totpURI).searchParams.get("secret");
    return (
      <>
        <p>
          V ověřovací aplikaci přidejte časový kód pro Cityvizor a ručně zadejte
          tento klíč:
        </p>
        <p className="break-all">
          <code>{key}</code>
        </p>
        {operation === "rotate-totp" ? (
          <AuthForm
            submit="Potvrdit nové zařízení"
            failure="Kód se nepodařilo ověřit. Pokud výměna vypršela, začněte znovu."
            onSubmit={async (data) => {
              const result = await authPost<{ backupCodes: string[] }>(
                path + "confirm-totp-rotation",
                { code: String(data.get("code")) },
              );
              setCodes(result.backupCodes);
              reset();
              await finishSessionChange();
            }}
          >
            <Field label="Kód z nové ověřovací aplikace">
              <input
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
              />
            </Field>
          </AuthForm>
        ) : (
          <VerificationForm
            allowBackup={false}
            onVerified={async () => {
              setCodes(setup.backupCodes);
              reset();
              await onEnabled();
            }}
          />
        )}
        <Button onClick={reset}>Zrušit nastavení</Button>
      </>
    );
  }
  if (operation)
    return (
      <AuthForm
        submit="Potvrdit heslem"
        failure="Operace se nezdařila. Zkontrolujte heslo a platnost přihlášení."
        secondary={<Button onClick={reset}>Zrušit</Button>}
        onSubmit={async (data) => {
          const result = await authPost<FactorSetup>(path + operation, {
            password: String(data.get("password")),
          });
          if (operation === "generate-backup-codes") {
            setCodes(result.backupCodes);
            reset();
          } else setSetup(result);
        }}
      >
        <Field label="Heslo">
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
          />
        </Field>
      </AuthForm>
    );
  return enabled ? (
    <>
      <p>
        Druhý faktor máte zapnutý. Nové záložní kódy zneplatní předchozí sadu.
      </p>
      <div className="toolbar">
        <Button onClick={() => setOperation("rotate-totp")}>
          Vyměnit zařízení
        </Button>
        <Button onClick={() => setOperation("generate-backup-codes")}>
          Vydat nové záložní kódy
        </Button>
      </div>
    </>
  ) : (
    <>
      <p>
        Při přihlášení budete kromě hesla zadávat kód z ověřovací aplikace. Pro
        obnovu přístupu dostanete záložní kódy.
      </p>
      <Button onClick={() => setOperation("enable")}>
        Nastavit druhý faktor
      </Button>
    </>
  );
}
