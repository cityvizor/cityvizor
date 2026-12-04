import { ActionMenu } from "@/components/ui/action-menu";
import { flushSync } from "react-dom";
import { ProfileStatus, profileStatusNames } from "@/components/ui/status";
import { useDirty } from "@/shared/use-dirty";
import { useState, useMemo } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import type { Profile } from "@/api/types";
import { profiles } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import { request, json, create } from "@/api/http";
import { queryClient } from "@/app/providers";
import { hasRole, canManageProfile } from "@/auth/auth-store";
import {
  Button,
  Field,
  Modal,
  Confirm,
  ErrorMessage,
} from "@/components/ui/primitives";
import { DataTable } from "@/components/ui/data-table";
import { typeNames, publicLink } from "@/shared/profile-links";
export function ProfileList({ childrenOf }: { childrenOf?: number }) {
  const query = useQuery({
    queryKey: keys.profiles,
    queryFn: ({ signal }) => profiles(signal),
  });
  const publicQuery = useQuery({
    queryKey: ["public-profiles"],
    queryFn: ({ signal }) =>
      request<Profile[]>("/api/public/profiles", { signal }),
    enabled: childrenOf !== undefined,
  });
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Profile>();
  const [detaching, setDetaching] = useState<Profile>();
  const navigate = useNavigate();
  const all = useMemo(
    () =>
      Array.from(
        new Map(
          [
            ...(childrenOf !== undefined ? publicQuery.data || [] : []),
            ...(query.data || []),
          ].map((p) => [p.id, p]),
        ).values(),
      ),
    [query.data, publicQuery.data, childrenOf],
  );
  const data = all.filter(
    (p) => childrenOf === undefined || p.parent === childrenOf,
  );
  const columns = useMemo<ColumnDef<Profile>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Název",
        cell: ({ row }) =>
          canManageProfile(row.original.id) ? (
            <Link
              to="/admin/profily/$profileId/prehled"
              params={{ profileId: String(row.original.id) }}
            >
              {row.original.name}
            </Link>
          ) : (
            row.original.name
          ),
      },
      {
        id: "type",
        accessorFn: (p) => typeNames[p.type],
        header: "Typ",
        cell: ({ row }) => typeNames[row.original.type],
      },
      {
        id: "parent",
        accessorFn: (p) =>
          p.parent
            ? all.find((x) => x.id === p.parent)?.name || "Profil #" + p.parent
            : "—",
        header: "Rodič",
      },
      {
        accessorKey: "status",
        header: "Stav",
        enableColumnFilter: false,
        cell: ({ row }) => (
          <>
            <ProfileStatus status={row.original.status} />
            {!row.original.parent && !row.original.sectionId && (
              <small className="subline">Nezařazený</small>
            )}
          </>
        ),
      },
      {
        id: "actions",
        header: "Akce",
        enableSorting: false,
        enableColumnFilter: false,
        cell: ({ row }) => (
          <div className="row-actions">
            {publicLink(row.original) && (
              <a
                href={publicLink(row.original)!}
                target="_blank"
                rel="noreferrer"
                className="public-profile-link"
                aria-label={"Veřejný profil " + row.original.name}
              >
                <span aria-hidden="true">↗</span>
              </a>
            )}
            {canManageProfile(row.original.id) && (
              <>
                <ActionMenu
                  label={"Akce profilu " + row.original.name}
                  actions={[
                    {
                      label: "Smazat",
                      danger: true,
                      onClick: () => setDeleting(row.original),
                    },
                    ...(childrenOf !== undefined
                      ? [
                          {
                            label: "Odpojit od rodiče",
                            onClick: () => setDetaching(row.original),
                          },
                        ]
                      : []),
                  ]}
                />
              </>
            )}
          </div>
        ),
      },
    ],
    [all, childrenOf],
  );
  return (
    <>
      <h1 className="sr-only">{childrenOf ? "Přímé podprofily" : "Profily"}</h1>
      {hasRole("admin") && childrenOf === undefined && (
        <div className="page-header section-actions">
          <Button variant="primary" onClick={() => setCreating(true)}>
            Přidat profil
          </Button>
        </div>
      )}
      <ErrorMessage
        error={
          query.error || (childrenOf !== undefined ? publicQuery.error : null)
        }
      />
      {query.isPending ? (
        <p role="status">Načítám profily…</p>
      ) : query.error && !query.data ? null : (
        <DataTable
          data={data}
          columns={columns}
          hiddenColumns={childrenOf !== undefined ? ["parent"] : []}
          empty="Nemáte dostupné profily."
          getId={(p) => String(p.id)}
          searchLabel="Hledat profily"
          searchText={(p) =>
            p.name +
            " " +
            (p.parent
              ? all.find((x) => x.id === p.parent)?.name ||
                "Profil #" + p.parent
              : "")
          }
          quickFilters={[
            {
              label: "Typ profilu",
              options: typeNames,
              value: (p) => p.type,
            },
            {
              label: "Viditelnost",
              options: profileStatusNames,
              value: (p) => p.status,
            },
          ]}
          inlineFilters
          renderMobile={(p) => (
            <>
              <div className="record-heading">
                {canManageProfile(p.id) ? (
                  <Link
                    to="/admin/profily/$profileId/prehled"
                    params={{ profileId: String(p.id) }}
                  >
                    {p.name}
                  </Link>
                ) : (
                  <strong>{p.name}</strong>
                )}
                {columns.find((c) => c.id === "actions") && (
                  <div>
                    {publicLink(p) && (
                      <a
                        href={publicLink(p)!}
                        target="_blank"
                        rel="noreferrer"
                        className="button secondary icon-button"
                        aria-label={"Veřejný profil " + p.name}
                      >
                        ↗
                      </a>
                    )}
                    {canManageProfile(p.id) && (
                      <ActionMenu
                        label={"Akce profilu " + p.name}
                        actions={[
                          {
                            label: "Smazat",
                            danger: true,
                            onClick: () => setDeleting(p),
                          },
                          ...(childrenOf !== undefined
                            ? [
                                {
                                  label: "Odpojit od rodiče",
                                  onClick: () => setDetaching(p),
                                },
                              ]
                            : []),
                        ]}
                      />
                    )}
                  </div>
                )}
              </div>
              <p>{typeNames[p.type]}</p>
              <ProfileStatus status={p.status} />
              {p.parent && childrenOf === undefined && (
                <small className="subline">
                  {all.find((x) => x.id === p.parent)?.name ||
                    "Profil #" + p.parent}
                </small>
              )}
            </>
          )}
        />
      )}
      {detaching && (
        <Confirm
          title={"Odpojit " + detaching.name + "?"}
          description="Profil a jeho data zůstanou zachované. Odstraní se pouze vazba na rodiče."
          actionLabel="Odpojit"
          onClose={() => setDetaching(undefined)}
          onConfirm={async () => {
            await request(
              "/api/admin/profiles/" + detaching.id,
              json("PATCH", { parent: null }),
            );
            await queryClient.invalidateQueries({ queryKey: keys.profiles });
            await queryClient.invalidateQueries({
              queryKey: keys.profile(detaching.id),
            });
            await publicQuery.refetch();
          }}
        />
      )}
      {creating && (
        <CreateProfile
          onClose={() => setCreating(false)}
          onCreated={(p) => {
            flushSync(() => setCreating(false));
            void navigate({
              to: "/admin/profily/$profileId/nastaveni",
              params: { profileId: String(p.id) },
            });
          }}
        />
      )}
      {deleting && (
        <Confirm
          title={"Smazat " + deleting.name + "?"}
          description="Odstraní se profil a jeho data. Přímé děti se nerekurzivně nemažou. Tuto operaci nelze vrátit."
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            await request("/api/admin/profiles/" + deleting.id, json("DELETE"));
            const result = await profiles();
            queryClient.setQueryData(keys.profiles, result);
            if (result.some((p) => p.id === deleting.id))
              throw new Error(
                "Profil je stále přítomen. Smazání nebylo potvrzeno.",
              );
            queryClient.removeQueries({ queryKey: keys.profile(deleting.id) });
            queryClient.removeQueries({ queryKey: keys.years(deleting.id) });
            queryClient.removeQueries({ queryKey: keys.imports(deleting.id) });
            await queryClient.invalidateQueries({
              queryKey: ["public-profiles"],
            });
          }}
        />
      )}
    </>
  );
}
function CreateProfile({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (p: Profile) => void;
}) {
  const [name, setName] = useState(""),
    [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  useDirty(!!name || !!url);
  return (
    <Modal
      title="Nový profil"
      open
      onClose={() => {
        if (busy) return;
        if ((!name && !url) || confirm("Zahodit rozepsaný profil?")) onClose();
      }}
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const p = await create<Profile>("profiles", {
              name: name.trim(),
              url: url.trim(),
            });
            await queryClient.invalidateQueries({ queryKey: keys.profiles });
            onCreated(p);
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Název">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Adresa">
          <input
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Field>
        <p>Profil vznikne skrytý, bez dat a bez nového účtu.</p>
        <ErrorMessage error={error} />
        <footer>
          <Button disabled={busy} onClick={onClose}>
            Zahodit
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !name.trim() || !url.trim()}
          >
            Vytvořit profil
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
