import type { ColumnDef } from "@tanstack/react-table";
import { ActionMenu } from "@/components/ui/action-menu";
import { DataTable } from "@/components/ui/data-table";
import { ImportStatus } from "@/components/ui/status";
import { YearEditor } from "./year-editor";
import { useState, useMemo, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useProfile } from "@/features/profiles/profile-shell";
import { years } from "@/api/profiles";
import type { Year } from "@/api/types";
import { keys } from "@/api/query-keys";
import { request, json } from "@/api/http";
import { queryClient } from "@/app/providers";
import {
  Button,
  Confirm,
  Notice,
  ErrorMessage,
} from "@/components/ui/primitives";
import { calendarDate, dateTime } from "@/shared/profile-links";
import { UploadWizard } from "@/features/imports/upload-wizard";
export const statusNames: Record<string, string> = {
  pending: "Čeká ve frontě",
  processing: "Zpracovává se",
  success: "Zpracováno",
  error: "Chyba",
};
export function Years() {
  const p = useProfile();
  const query = useQuery({
    queryKey: keys.years(p.id),
    queryFn: ({ signal }) => years(p.id, signal),
  });
  const [editing, setEditing] = useState<Year | null | undefined>(),
    [deleting, setDeleting] = useState<Year>(),
    [upload, setUpload] = useState<number>(),
    [error, setError] = useState<unknown>();
  const refresh = useCallback(async () => {
    const list = await years(p.id);
    queryClient.setQueryData(keys.years(p.id), list);
    return list;
  }, [p.id]);
  const menu = useCallback(
    (y: Year) => {
      return (
        <ActionMenu
          label={"Akce roku " + y.year}
          actions={[
            { label: "Upravit rok", onClick: () => setEditing(y) },
            {
              label: y.hidden ? "Zveřejnit" : "Skrýt",
              onClick: async () => {
                setError(null);
                try {
                  await request(
                    "/api/admin/profiles/" + p.id + "/years/" + y.year,
                    json("PATCH", { hidden: !y.hidden }),
                    "text",
                  );
                  const result = await refresh();
                  if (
                    result.find((x) => x.year === y.year)?.hidden !== !y.hidden
                  )
                    throw new Error("Změna viditelnosti nebyla potvrzena.");
                } catch (e) {
                  setError(e);
                }
              },
            },
            {
              label: "Export ZIP",
              href: "/api/exports/profiles/" + p.id + "/all/" + y.year,
            },
            {
              label: "Smazat rok",
              danger: true,
              onClick: () => setDeleting(y),
            },
          ]}
        />
      );
    },
    [p.id, refresh],
  );
  const actions = useCallback(
    (y: Year) => {
      return (
        <div className="row-actions">
          <Button variant="primary" onClick={() => setUpload(y.year)}>
            Nahrát data
          </Button>
          {menu(y)}
        </div>
      );
    },
    [menu],
  );
  const columns = useMemo<ColumnDef<Year>[]>(
    () => [
      {
        accessorKey: "year",
        header: "Rok",
        cell: ({ row }) => (
          <>
            <strong className="year-number">{row.original.year}</strong>
            <span className="badge">
              {row.original.hidden ? "Skrytý" : "Zveřejněný"}
            </span>
          </>
        ),
      },
      {
        id: "status",
        header: "Poslední import",
        accessorFn: (y) => y.status,
        cell: ({ row }) => (
          <>
            <ImportStatus status={row.original.status} />
            <small className="subline">
              {dateTime(row.original.statusTime)}
            </small>
          </>
        ),
      },
      {
        accessorKey: "validity",
        header: "Platnost dat",
        cell: ({ row }) => calendarDate(row.original.validity),
      },
      {
        id: "source",
        header: "Načítání",
        accessorFn: (y) => (y.importUrl ? y.importFormat : ""),
        cell: ({ row }) => source(row.original),
      },
      {
        id: "actions",
        header: "Akce",
        enableSorting: false,
        cell: ({ row }) => actions(row.original),
      },
    ],
    [actions],
  );
  return (
    <>
      <div className="page-header section-actions">
        <h2 className="sr-only">Rozpočtové roky</h2>
        <div className="toolbar">
          <Button variant="primary" onClick={() => setEditing(null)}>
            Přidat rozpočtový rok
          </Button>
        </div>
      </div>
      <ErrorMessage error={query.error || error} />
      {query.isPending ? (
        <p role="status">Načítám roky…</p>
      ) : query.error && !query.data ? null : !query.data?.length ? (
        <Notice>Profil nemá rozpočtový rok. Nejprve jej přidejte.</Notice>
      ) : (
        <DataTable
          data={query.data}
          getId={(y) => String(y.year)}
          initialSorting={[{ id: "year", desc: true }]}
          showSearch={false}
          columns={columns}
          renderMobile={(y) => (
            <>
              <div className="record-heading">
                <div>
                  <strong className="year-number">{y.year}</strong>
                  <span className="badge">
                    {y.hidden ? "Skrytý" : "Zveřejněný"}
                  </span>
                </div>
                {menu(y)}
              </div>
              <div className="record-status">
                <ImportStatus status={y.status} />
                <small>{dateTime(y.statusTime)}</small>
              </div>
              <dl className="record-facts">
                <div>
                  <dt>Platnost dat</dt>
                  <dd>{calendarDate(y.validity)}</dd>
                </div>
                <div>
                  <dt>Načítání</dt>
                  <dd>{source(y)}</dd>
                </div>
              </dl>
              <Button variant="primary" onClick={() => setUpload(y.year)}>
                Nahrát data
              </Button>
            </>
          )}
        />
      )}
      <p className="muted">
        Export není úplná záloha ani původní zdrojové soubory. Obsahuje
        účetnictví, akce a platby z veřejných pohledů; u skrytých dat může být
        prázdný. Skrytí roku nevypíná automatický zdroj.
      </p>
      {editing !== undefined && (
        <YearEditor year={editing} onClose={() => setEditing(undefined)} />
      )}{" "}
      {deleting && (
        <Confirm
          title={"Smazat rok " + deleting.year + "?"}
          description={
            "Profil " +
            p.name +
            ": odstranění dat roku včetně PBO plánů. Operaci nelze vrátit."
          }
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            await request(
              "/api/admin/profiles/" + p.id + "/years/" + deleting.year,
              json("DELETE"),
              "text",
            );
            const list = await refresh();
            if (list.some((x) => x.year === deleting.year))
              throw new Error(
                "Rok je stále přítomen. Smazání nebylo potvrzeno.",
              );
          }}
        />
      )}
      {upload !== undefined && (
        <UploadWizard year={upload} onClose={() => setUpload(undefined)} />
      )}
    </>
  );
}

function source(y: Year) {
  return y.importUrl ? (
    <span>
      {y.importFormat} · {y.importPeriodMinutes} min
    </span>
  ) : (
    <span className="muted year-source">Bez automatického zdroje</span>
  );
}
