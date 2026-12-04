import { useState, type ReactNode } from "react";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Button } from "./primitives";
import { FilterPills } from "./filter-pills";
export const normalize = (value: unknown) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("cs");
export function Pagination({
  page,
  size,
  count,
  total,
  onPage,
  onSize,
}: {
  page: number;
  size: number;
  count: number;
  total: number;
  onPage: (p: number) => void;
  onSize: (s: number) => void;
}) {
  return (
    <div className="pagination">
      <span>
        {count ? page * size + 1 : 0}–{Math.min((page + 1) * size, count)} z{" "}
        {count} · celkem {total}
      </span>
      <div className="toolbar">
        <label>
          Na stránce{" "}
          <select
            aria-label="Počet na stránce"
            value={size}
            onChange={(e) => onSize(Number(e.target.value))}
          >
            {[25, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <Button
          aria-label="Předchozí stránka"
          disabled={!page}
          onClick={() => onPage(page - 1)}
        >
          ←
        </Button>
        <span>
          {page + 1} / {Math.max(1, Math.ceil(count / size))}
        </span>
        <Button
          aria-label="Další stránka"
          disabled={(page + 1) * size >= count}
          onClick={() => onPage(page + 1)}
        >
          →
        </Button>
      </div>
    </div>
  );
}
export function DataTable<T>({
  data,
  columns,
  empty = "Žádné záznamy.",
  searchLabel = "Hledat",
  searchText,
  quickFilters = [],
  renderMobile,
  initialSorting,
  getId,
  toolbar,
  hiddenColumns = [],
  showSearch = true,
  inlineFilters = false,
}: {
  data: T[];
  columns: ColumnDef<T>[];
  empty?: string;
  searchLabel?: string;
  searchText?: (row: T) => string;
  quickFilters?: {
    label: string;
    options: Record<string, string>;
    value: (row: T) => string;
  }[];
  renderMobile?: (row: T) => ReactNode;
  initialSorting?: SortingState;
  getId?: (row: T) => string;
  toolbar?: ReactNode;
  hiddenColumns?: string[];
  showSearch?: boolean;
  inlineFilters?: boolean;
}) {
  const [sorting, setSorting] = useState<SortingState>(
    initialSorting ?? [
      {
        id: String(
          (columns[0] as { accessorKey?: string; id?: string }).id ??
            (columns[0] as { accessorKey?: string }).accessorKey,
        ),
        desc: false,
      },
    ],
  );
  const [search, setSearch] = useState("");
  const [quick, setQuick] = useState<Record<string, string>>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 25 });
  const reset = () => setPagination((p) => ({ ...p, pageIndex: 0 }));
  const filtered = data.filter(
    (row) =>
      (!search ||
        normalize(searchText?.(row) ?? JSON.stringify(row)).includes(
          normalize(search),
        )) &&
      quickFilters.every(
        (f) => !quick[f.label] || f.value(row) === quick[f.label],
      ),
  );
  const collator = new Intl.Collator("cs", { numeric: true });
  const table = useReactTable({
    data: filtered,
    columns,
    getRowId: getId,
    defaultColumn: {
      sortingFn: (a, b, id) =>
        collator.compare(
          String(a.getValue(id) ?? ""),
          String(b.getValue(id) ?? ""),
        ) || a.id.localeCompare(b.id),
    },
    state: {
      sorting,
      pagination,
      columnVisibility: Object.fromEntries(
        hiddenColumns.map((id) => [id, false]),
      ),
    },
    onSortingChange: (u) => {
      setSorting(u);
      reset();
    },
    onPaginationChange: setPagination,
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  const count = filtered.length;
  const last = Math.max(0, Math.ceil(count / pagination.pageSize) - 1);
  // Odstranění posledního řádku zachová poslední existující stránku.
  if (pagination.pageIndex > last)
    setPagination({ ...pagination, pageIndex: last });
  const hasFilters = !!search || Object.values(quick).some(Boolean);
  return (
    <>
      {(showSearch || quickFilters.length > 0 || toolbar) && (
        <div
          className={
            "filter-bar filter-bar-aligned" +
            (inlineFilters ? " filter-bar-inline" : "")
          }
        >
          {showSearch && (
            <label className="search-field">
              <span className="sr-only">{searchLabel}</span>
              <input
                type="search"
                aria-label={searchLabel}
                value={search}
                placeholder={
                  searchLabel === "Hledat profily"
                    ? "Hledat podle názvu profilu nebo rodiče…"
                    : "Jméno, e-mail nebo login…"
                }
                onChange={(e) => {
                  setSearch(e.target.value);
                  reset();
                }}
              />
            </label>
          )}
          <div className="quick-filter-groups">
            {quickFilters.map((f) => (
              <FilterPills
                key={f.label}
                label={f.label}
                value={quick[f.label] ?? ""}
                options={[
                  {
                    value: "",
                    label: "Všechny",
                    accessibleLabel:
                      f.label === "Typ profilu"
                        ? "Všechny typy"
                        : f.label === "Viditelnost"
                          ? "Všechny viditelnosti"
                          : "Všechny · " + f.label,
                  },
                  ...Object.entries(f.options).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
                onChange={(value) => {
                  setQuick({ ...quick, [f.label]: value });
                  reset();
                }}
              />
            ))}
          </div>
          {toolbar}
        </div>
      )}
      {hasFilters && (
        <div className="filter-chips">
          {search && (
            <Button
              onClick={() => {
                setSearch("");
                reset();
              }}
            >
              Hledání: {search} ×
            </Button>
          )}
          {quickFilters
            .filter((f) => quick[f.label])
            .map((f) => (
              <Button
                key={f.label}
                onClick={() => {
                  setQuick({ ...quick, [f.label]: "" });
                  reset();
                }}
              >
                {f.label}: {f.options[quick[f.label]]} ×
              </Button>
            ))}
          <Button
            onClick={() => {
              setSearch("");
              setQuick({});
              reset();
            }}
          >
            Vymazat filtry
          </Button>
        </div>
      )}
      {renderMobile && (
        <div className="mobile-sorting" aria-label="Řazení seznamu">
          <label>
            Řadit podle
            <select
              aria-label="Řadit podle"
              value={sorting[0]?.id ?? ""}
              onChange={(e) =>
                table.setSorting(
                  e.target.value
                    ? [{ id: e.target.value, desc: sorting[0]?.desc ?? false }]
                    : [],
                )
              }
            >
              <option value="">Výchozí pořadí</option>
              {table
                .getAllLeafColumns()
                .filter((c) => c.getCanSort() && c.getIsVisible())
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {String(c.columnDef.header)}
                  </option>
                ))}
            </select>
          </label>
          <Button
            disabled={!sorting.length}
            aria-label="Směr řazení"
            aria-description={
              sorting[0]?.desc
                ? "Aktuálně sestupně. Přepnout na vzestupné řazení."
                : "Aktuálně vzestupně. Přepnout na sestupné řazení."
            }
            onClick={() =>
              table.setSorting([{ id: sorting[0].id, desc: !sorting[0].desc }])
            }
          >
            {sorting[0]?.desc ? "Sestupně ↓" : "Vzestupně ↑"}
          </Button>
        </div>
      )}
      <div
        className={renderMobile ? "table-wrap responsive-table" : "table-wrap"}
        role="region"
        aria-label="Tabulka s filtry"
      >
        <table>
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => (
                  <th
                    key={h.id}
                    aria-sort={
                      h.column.getIsSorted() === "asc"
                        ? "ascending"
                        : h.column.getIsSorted() === "desc"
                          ? "descending"
                          : undefined
                    }
                  >
                    {h.column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={h.column.getToggleSortingHandler()}
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {h.column.getIsSorted() === "asc"
                          ? " ↑"
                          : h.column.getIsSorted() === "desc"
                            ? " ↓"
                            : ""}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr key={r.id}>
                {r.getVisibleCells().map((c) => (
                  <td key={c.id}>
                    {flexRender(c.column.columnDef.cell, c.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {renderMobile && (
        <div className="mobile-records">
          {table.getRowModel().rows.map((r) => (
            <article className="record-card" key={r.id}>
              {renderMobile(r.original)}
            </article>
          ))}
        </div>
      )}
      {!count && (
        <div className="empty">
          {data.length ? "Filtru neodpovídají žádné záznamy." : empty}
        </div>
      )}
      <Pagination
        page={Math.min(pagination.pageIndex, last)}
        size={pagination.pageSize}
        count={count}
        total={data.length}
        onPage={(pageIndex) => setPagination((p) => ({ ...p, pageIndex }))}
        onSize={(pageSize) => setPagination({ pageSize, pageIndex: 0 })}
      />
    </>
  );
}
