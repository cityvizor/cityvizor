import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, json, request } from "@/api/http";
import { keys } from "@/api/query-keys";
import type { User } from "@/api/types";
import { AuthForm } from "@/auth/forms";
import {
  Button,
  ErrorMessage,
  Field,
  Notice,
} from "@/components/ui/primitives";
import { dateTime } from "@/shared/profile-links";

type InvitationState = {
  id: string;
  status: "pending" | "expired" | "revoked" | "accepted";
  email: string;
  expiresAt: string;
  deliveryStatus: "pending" | "sent" | "failed";
};
const statuses = {
  pending: "Čeká na aktivaci",
  expired: "Platnost vypršela",
  revoked: "Zrušena",
  accepted: "Účet je aktivovaný",
};

export function InvitationCard({
  user,
  disabled,
}: {
  user: User;
  disabled: boolean;
}) {
  const recovery = user.canRecover;
  const path = "/api/admin/users/" + user.id + "/invitation";
  const queryKey = keys.invitation(user.id);
  const queryClient = useQueryClient();
  const [delivery, setDelivery] = useState("");
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => request<InvitationState | null>(path, { signal }),
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => {
      try {
        await request(
          path + "?id=" + encodeURIComponent(id),
          json("DELETE"),
          "text",
        );
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 409)) throw error;
      }
    },
    onSuccess: async () => {
      setDelivery("");
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const invitation = query.data;
  return (
    <section className="card">
      <h2>{recovery ? "Obnova přístupu" : "Pozvánka k novému přihlášení"}</h2>
      {recovery && (
        <p>
          Nejdřív ověřte totožnost správce a jeho adresu. Odkaz platí 30 minut.
          Po nastavení hesla zůstane dvoufázové ověření zachované a původní
          přihlášení přestane fungovat.
        </p>
      )}
      {disabled && <p>Nejdřív uložte změny účtu.</p>}
      {query.isPending && <p role="status">Načítám pozvánku…</p>}
      <ErrorMessage error={query.error || revoke.error} />
      {invitation && (
        <p>
          {recovery && invitation.status === "pending"
            ? "Čeká na obnovu"
            : statuses[invitation.status]}{" "}
          · {invitation.email}
          {invitation.status === "pending" &&
            ` · Platí do ${dateTime(invitation.expiresAt)}`}
          {invitation.deliveryStatus === "failed" &&
            " · E-mail se nepodařilo odeslat"}
        </p>
      )}
      {delivery && <Notice>{delivery}</Notice>}
      {query.isSuccess && invitation?.status !== "accepted" && (
        <AuthForm
          disabled={disabled || revoke.isPending}
          submit={
            recovery
              ? "Poslat odkaz k obnově"
              : invitation
                ? "Poslat novou pozvánku"
                : "Poslat pozvánku"
          }
          failure={
            recovery
              ? "Zkontrolujte vlastní heslo, adresu příjemce a stav účtu."
              : "Pozvánku se nepodařilo uložit. Zkontrolujte roli, e-mail a stav účtu."
          }
          onSubmit={async (data) => {
            const result = await request<{ deliveryStatus: "sent" | "failed" }>(
              path,
              json("POST", {
                email: String(data.get("email")).trim(),
                ...(recovery && {
                  recovery: true,
                  password: data.get("password"),
                }),
              }),
            );
            setDelivery(
              result.deliveryStatus === "sent"
                ? recovery
                  ? "Odkaz k obnově byl odeslán."
                  : "Pozvánka byla odeslána."
                : "E-mail se nepodařilo odeslat.",
            );
            await queryClient.invalidateQueries({ queryKey });
            if (!recovery)
              await Promise.all(
                [keys.user(user.id), keys.users, ["profile-managers"]].map(
                  (queryKey) => queryClient.invalidateQueries({ queryKey }),
                ),
              );
          }}
          secondary={
            invitation?.status === "pending" && (
              <Button
                disabled={disabled || revoke.isPending}
                onClick={() => revoke.mutate(invitation.id)}
              >
                {recovery ? "Zrušit odkaz" : "Zrušit pozvánku"}
              </Button>
            )
          }
        >
          <Field label="E-mail příjemce">
            <input
              key={invitation?.email || user.email}
              type="email"
              name="email"
              defaultValue={
                recovery ? "" : invitation?.email || user.email || ""
              }
              maxLength={254}
              required
            />
          </Field>
          {recovery && (
            <Field label="Vaše heslo pro potvrzení">
              <input
                key={invitation?.id}
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
          )}
        </AuthForm>
      )}
      {query.error instanceof ApiError && query.error.status === 404 && (
        <Notice>Pozvánky v tomto prostředí nejsou dostupné.</Notice>
      )}
    </section>
  );
}
