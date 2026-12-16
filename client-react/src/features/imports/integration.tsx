import { useState } from "react";
import { useProfile } from "@/features/profiles/profile-shell";
import { request, json } from "@/api/http";
import {
  Button,
  Notice,
  ErrorMessage,
  Confirm,
} from "@/components/ui/primitives";

const importEndpoints = [
  { path: "accounting", title: "Import pro tento profil" },
  {
    path: "subprofiles/plans/real",
    title: "Hromadný export příspěvkovek z GINIS ODT",
    description:
      "V GINISu použijte tuto adresu a token zřizovatele. GINIS pošle jeden ZIP za každou organizaci.",
  },
  {
    path: "subprofile-accounting",
    title: "Import pro přímé podprofily (společný ZIP)",
    description: "Jeden společný ZIP s dílčími ZIPy jednotlivých organizací.",
  },
];

export function Integration() {
  const p = useProfile();
  const [token, setToken] = useState(""),
    [error, setError] = useState<unknown>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [revoke, setRevoke] = useState(false);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Zkopírováno.");
    } catch {
      setMessage(
        "Kopírování není dostupné. Označte text a zkopírujte jej ručně.",
      );
    }
  }
  return (
    <>
      <h2 className="sr-only">API a integrace</h2>
      {importEndpoints.map(({ path, title, description }) => {
        const url = `${location.origin}/api/import/profiles/${p.id}/${path}`;
        return (
          <section className="card" key={path}>
            <h3>{title}</h3>
            <p className="token">POST {url}</p>
            <Button onClick={() => void copy(url)}>Kopírovat adresu</Button>
            {description && <p className="muted">{description}</p>}
          </section>
        );
      })}
      <section className="card">
        <h2>Servisní token</h2>
        <p>
          Token slouží pro import tohoto profilu. Není přihlašovacím tokenem a
          jeho vydání nic neodesílá e-mailem.
        </p>
        <div className="toolbar">
          <Button
            disabled={busy}
            variant="primary"
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                setToken(
                  await request<string>(
                    "/api/admin/profiles/" + p.id + "/import-token",
                    {},
                    "text",
                  ),
                );
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            Vygenerovat token
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => setRevoke(true)}
          >
            Zneplatnit všechny tokeny
          </Button>
        </div>
        {token && (
          <>
            <p className="token">{token}</p>
            <Button onClick={() => void copy(token)}>Kopírovat token</Button>
          </>
        )}
        <ErrorMessage error={error} />
        {message && <Notice>{message}</Notice>}
      </section>
      {revoke && (
        <Confirm
          title="Zneplatnit všechny servisní tokeny?"
          actionLabel="Zneplatnit tokeny"
          description={
            "Profil " +
            p.name +
            ": všechny dosavadní servisní tokeny přestanou platit a integrace, které je používají, přestanou fungovat. Běžné přihlášení zůstane platné."
          }
          onClose={() => setRevoke(false)}
          onConfirm={async () => {
            await request(
              "/api/admin/profiles/" + p.id + "/import-token",
              json("DELETE"),
              "text",
            );
            setToken("");
            setMessage(
              "Server potvrdil odvolání všech servisních tokenů profilu.",
            );
          }}
        />
      )}
    </>
  );
}
