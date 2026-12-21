import { createFileRoute, useLocation } from "@tanstack/react-router";
import { json, request } from "@/api/http";
import { AuthPage, PasswordLinkForm } from "@/auth/forms";

export const Route = createFileRoute("/pozvanka")({ component: Invitation });

function Invitation() {
  const hash = useLocation({ select: (location) => location.hash });
  const params = new URLSearchParams(hash);
  const recovery = params.has("recovery");
  const token = params.get("token") || "";

  return (
    <AuthPage title={recovery ? "Obnova přístupu" : "Aktivace účtu"}>
      {recovery && (
        <p>
          Nové heslo bude fungovat jen v nové administraci. Dvoufázové ověření
          zůstane zachované.
        </p>
      )}
      <PasswordLinkForm
        key={token}
        token={token}
        accept={(body) =>
          request("/api/account/invitations/accept", json("POST", body), "text")
        }
        submit={recovery ? "Nastavit nové heslo" : "Aktivovat účet"}
        success={
          recovery
            ? "Přístup byl obnoven. Přihlaste se původním jménem nebo e-mailem a novým heslem."
            : "Účet je aktivovaný. Přihlaste se e-mailem a novým heslem v nové administraci."
        }
        failure="Odkaz se nepodařilo použít. Otevřete poslední odkaz nebo požádejte o nový."
      />
    </AuthPage>
  );
}
