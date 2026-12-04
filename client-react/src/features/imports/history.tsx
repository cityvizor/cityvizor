import type { ColumnDef } from "@tanstack/react-table";
import type { ImportJob } from "@/api/types";
import { DataTable } from "@/components/ui/data-table";
import { ImportStatus } from "@/components/ui/status";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useProfile } from "@/features/profiles/profile-shell";
import { imports } from "@/api/profiles";
import { keys } from "@/api/query-keys";
import {
  Button,
  ErrorMessage,
  Modal,
  Notice,
} from "@/components/ui/primitives";
import { calendarDate, dateTime } from "@/shared/profile-links";
import { importStatusNames as statusNames } from "@/components/ui/status";
export function History() {
  const p = useProfile();
  const query = useQuery({
    queryKey: keys.imports(p.id),
    queryFn: ({ signal }) => imports(p.id, signal),
  });
  const [selectedId, setSelectedId] = useState<number>();
  const selected = query.data?.find((job) => job.id === selectedId);
  const columns = useMemo<ColumnDef<ImportJob>[]>(
    () => [
      {
        id: "created",
        header: "Importy podle data vytvoření",
        accessorFn: (j) => j.created,
        sortingFn: (a, b) =>
          new Date(a.original.created || 0).getTime() -
            new Date(b.original.created || 0).getTime() ||
          a.original.id - b.original.id,
        cell: ({ row }) => {
          const job = row.original;
          return (
            <details className="history-entry" key={job.id}>
              <summary className="history-summary">
                <span className="history-identity">
                  <strong>Import #{job.id}</strong>
                  <small>Rok {job.year}</small>
                </span>
                <span className="history-status">
                  <ImportStatus status={job.status} />
                  {job.warningCount != null && (
                    <small
                      className={job.warningCount ? "warning-count" : "muted"}
                    >
                      Varování: {job.warningCount}
                    </small>
                  )}
                </span>
                <span className="history-date">
                  <small>Vytvořeno</small>
                  <span>{dateTime(job.created)}</span>
                </span>
              </summary>
              <dl className="history-facts">
                <div>
                  <dt>Začátek</dt>
                  <dd>{dateTime(job.started)}</dd>
                </div>
                <div>
                  <dt>Dokončení</dt>
                  <dd>{dateTime(job.finished)}</dd>
                </div>
                <div>
                  <dt>Platnost dat</dt>
                  <dd>{calendarDate(job.validity)}</dd>
                </div>
              </dl>
              {job.error && <p role="alert">{job.error}</p>}
              <pre>{job.logs || "Log zatím není dostupný."}</pre>
              <Button onClick={() => setSelectedId(job.id)}>
                Otevřít detail logu
              </Button>
            </details>
          );
        },
      },
    ],
    [],
  );
  return (
    <>
      <h2 className="sr-only">Logy importů</h2>
      <ErrorMessage error={query.error} />
      {query.isPending ? (
        <p>Načítám historii…</p>
      ) : query.error && !query.data ? null : !query.data?.length ? (
        <Notice>Žádná importní úloha.</Notice>
      ) : (
        <DataTable
          data={query.data}
          getId={(j) => String(j.id)}
          initialSorting={[{ id: "created", desc: true }]}
          showSearch={false}
          quickFilters={[
            {
              label: "Rok importu",
              options: Object.fromEntries(
                [...new Set(query.data.map((j) => j.year))]
                  .sort((a, b) => b - a)
                  .map((y) => [String(y), String(y)]),
              ),
              value: (j) => String(j.year),
            },
            {
              label: "Stav importu",
              options: Object.fromEntries(
                [...new Set(query.data.map((j) => j.status))].map((status) => [
                  status,
                  statusNames[status] || status,
                ]),
              ),
              value: (j) => j.status,
            },
          ]}
          columns={columns}
        />
      )}
      {selected && (
        <Modal
          title={"Import #" + selected.id + " · " + selected.year}
          open
          sheet
          onClose={() => setSelectedId(undefined)}
        >
          <p className="muted">
            {p.name} · {selected.year}
          </p>
          <ImportStatus status={selected.status} />
          <p>Platnost: {calendarDate(selected.validity)}</p>
          <p>Vytvořeno: {dateTime(selected.created)}</p>
          <p>Začátek: {dateTime(selected.started)}</p>
          <p>Dokončení: {dateTime(selected.finished)}</p>
          {selected.warningCount != null && (
            <p>Varování: {selected.warningCount}</p>
          )}
          <ErrorMessage error={query.error} />
          <p>{selected.error}</p>
          <pre>{selected.logs || "Log zatím není dostupný."}</pre>
          <Button onClick={() => void query.refetch()}>Obnovit log</Button>
        </Modal>
      )}
    </>
  );
}
