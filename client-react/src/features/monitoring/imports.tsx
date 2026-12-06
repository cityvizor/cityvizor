import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Route } from "@/routes/admin.importy";
import {
  globalImports,
  type GlobalImport,
  type ImportFilter,
} from "@/api/monitoring";
import { Button, Notice, ErrorMessage } from "@/components/ui/primitives";
import { Pagination } from "@/components/ui/data-table";
import { FilterPills } from "@/components/ui/filter-pills";
import { ImportStatus } from "@/components/ui/status";
import { dateTime } from "@/shared/profile-links";
import { ImportDetail } from "./import-detail";
const filters: [ImportFilter, string][] = [
  ["all", "Všechny"],
  ["error", "Chyby"],
  ["success", "Úspěšné"],
  ["running", "Probíhající"],
];
function duration(job: GlobalImport) {
  if (!job.started || !job.finished) return "—";
  const seconds = Math.round(
    (Date.parse(job.finished) - Date.parse(job.started)) / 1000,
  );
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  return seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
export function AdminImports() {
  const { status, latest, q } = Route.useSearch();
  return (
    <ImportList
      key={`${status}-${latest}`}
      status={status}
      latest={latest}
      profileName={q ?? ""}
    />
  );
}
function ImportList({
  status,
  latest,
  profileName,
}: {
  status: ImportFilter;
  latest: boolean;
  profileName: string;
}) {
  const navigate = Route.useNavigate();
  const [page, setPage] = useState(0),
    [size, setSize] = useState(25),
    [selected, setSelected] = useState<number>();
  const query = useQuery({
    queryKey: ["global-imports", status, latest, page, size, profileName],
    queryFn: ({ signal }) =>
      globalImports(status, latest, page, size, profileName, signal),
  });
  const data = query.data;
  return (
    <>
      <h1 className="sr-only">Importy dat</h1>
      <div className="filter-bar monitoring-filters filter-bar-aligned">
        <label className="search-field">
          <span className="sr-only">Hledat podle profilu</span>
          <input
            type="search"
            aria-label="Hledat podle profilu"
            value={profileName}
            maxLength={200}
            placeholder="Název profilu…"
            onChange={(e) => {
              setPage(0);
              void navigate({
                search: { status, latest, q: e.target.value || undefined },
                replace: true,
              });
            }}
          />
        </label>
        <FilterPills
          label="Stav importu"
          value={status}
          options={filters.map(([value, label]) => ({ value, label }))}
          onChange={(value) =>
            void navigate({
              search: {
                status: value as ImportFilter,
                latest,
                q: profileName || undefined,
              },
            })
          }
        />
        <label className="monitoring-check">
          <input
            type="checkbox"
            checked={latest}
            onChange={(e) =>
              void navigate({
                search: {
                  status,
                  latest: e.target.checked,
                  q: profileName || undefined,
                },
              })
            }
          />
          Jen poslední pokus každého roku
        </label>
      </div>
      <ErrorMessage error={query.error} />
      {query.isPending ? (
        <p role="status">Načítám importy…</p>
      ) : (
        data && (
          <>
            {!data.rows.length ? (
              <Notice>Žádné importy pro vybraný filtr.</Notice>
            ) : (
              <div className="monitoring-import-list">
                <table
                  className="monitoring-import-table"
                  aria-label="Importy dat"
                >
                  <thead>
                    <tr>
                      <th scope="col">Profil</th>
                      <th scope="col">Rok</th>
                      <th scope="col">Stav</th>
                      <th scope="col">Spuštěno</th>
                      <th scope="col">Trvání</th>
                      <th scope="col">Formát</th>
                      <th scope="col">
                        <span className="sr-only">Průběh</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((job) => (
                      <tr key={job.id}>
                        <td className="monitoring-profile-cell">
                          <Link
                            to="/admin/profily/$profileId/data"
                            params={{ profileId: String(job.profileId) }}
                          >
                            {job.profileName}
                          </Link>
                        </td>
                        <td data-label="Rok">{job.year}</td>
                        <td className="monitoring-status-cell">
                          <ImportStatus status={job.status} />
                          {job.warningCount != null && job.warningCount > 0 && (
                            <small className="warning-count">
                              Varování: {job.warningCount}
                            </small>
                          )}
                        </td>
                        <td
                          data-label="Spuštěno"
                          className="monitoring-time-cell"
                        >
                          {dateTime(job.started)}
                        </td>
                        <td data-label="Trvání">{duration(job)}</td>
                        <td data-label="Formát">{job.format || "—"}</td>
                        <td className="monitoring-action-cell">
                          <Button
                            onClick={() => setSelected(job.id)}
                            aria-label={`Průběh importu #${job.id}`}
                          >
                            Průběh
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              page={data.page}
              size={size}
              count={data.total}
              total={data.total}
              onPage={setPage}
              onSize={(value) => {
                setSize(value);
                setPage(0);
              }}
            />
          </>
        )
      )}
      {selected !== undefined && (
        <ImportDetail id={selected} onClose={() => setSelected(undefined)} />
      )}
    </>
  );
}
