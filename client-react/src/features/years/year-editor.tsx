import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import type { Year } from "@/api/types";
import { years } from "@/api/profiles";
import { request, json } from "@/api/http";
import { keys } from "@/api/query-keys";
import { queryClient } from "@/app/providers";
import { useProfile } from "@/features/profiles/profile-shell";
import { useDirty } from "@/shared/use-dirty";
import {
  Button,
  Field,
  Modal,
  Notice,
  ErrorMessage,
} from "@/components/ui/primitives";
const yearSchema = z
  .object({
    year: z.coerce.number<number>().int().min(1900).max(9999),
    hidden: z.boolean(),
    importUrl: z.string().trim(),
    importFormat: z.string(),
    importPeriodMinutes: z.coerce.number<number>().int().min(0),
  })
  .superRefine((v, ctx) => {
    if (v.importUrl) {
      try {
        const u = new URL(v.importUrl);
        if (!["http:", "https:"].includes(u.protocol)) throw new Error();
      } catch {
        ctx.addIssue({
          code: "custom",
          path: ["importUrl"],
          message: "Zadejte přímou HTTP(S) URL ZIPu.",
        });
      }
      if (!["cityvizor", "internetstream"].includes(v.importFormat))
        ctx.addIssue({
          code: "custom",
          path: ["importFormat"],
          message: "Vyberte formát.",
        });
      if (v.importPeriodMinutes <= 0)
        ctx.addIssue({
          code: "custom",
          path: ["importPeriodMinutes"],
          message: "Interval musí být kladné celé číslo minut.",
        });
    }
  });
export function YearEditor({
  year,
  onClose,
}: {
  year: Year | null;
  onClose: () => void;
}) {
  const p = useProfile();
  const [error, setError] = useState<unknown>();
  const form = useForm({
    resolver: zodResolver(yearSchema),
    defaultValues: {
      year: year?.year || new Date().getFullYear() + 1,
      hidden: year?.hidden ?? true,
      importUrl: year?.importUrl || "",
      importFormat: year?.importFormat || "cityvizor",
      importPeriodMinutes: year?.importPeriodMinutes || 60,
    },
  });
  useDirty(form.formState.isDirty);
  const close = () => {
    if (
      !form.formState.isSubmitting &&
      (!form.formState.isDirty || confirm("Zahodit změny roku?"))
    )
      onClose();
  };
  return (
    <Modal
      title={year ? "Upravit rok " + year.year : "Přidat rozpočtový rok"}
      open
      onClose={close}
      busy={form.formState.isSubmitting}
    >
      <form
        onSubmit={form.handleSubmit(async (values) => {
          setError(null);
          try {
            const dto = {
              hidden: values.hidden,
              importUrl: values.importUrl || null,
              importFormat: values.importFormat,
              importPeriodMinutes: values.importPeriodMinutes,
            };
            await request(
              "/api/admin/profiles/" +
                p.id +
                "/years/" +
                (year?.year ?? values.year),
              json(year ? "PATCH" : "PUT", dto),
              "text",
            );
            const result = await years(p.id);
            queryClient.setQueryData(keys.years(p.id), result);
            const saved = result.find((x) => x.year === values.year);
            if (
              !saved ||
              saved.hidden !== dto.hidden ||
              (saved.importUrl || null) !== dto.importUrl ||
              (dto.importUrl &&
                (saved.importFormat !== dto.importFormat ||
                  saved.importPeriodMinutes !== dto.importPeriodMinutes))
            )
              throw new Error(
                "Uložení roku se nepodařilo ověřit. Zkontrolujte znovu načtený seznam před opakováním.",
              );
            onClose();
          } catch (e) {
            setError(e);
          }
        })}
      >
        <p className="muted">{p.name}</p>
        <section className="form-section">
          <h3>Rok a viditelnost</h3>
          <Field label="Rok" error={form.formState.errors.year?.message}>
            <input
              type="number"
              readOnly={!!year}
              disabled={form.formState.isSubmitting}
              {...form.register("year")}
            />
          </Field>
          <Field label="Skrýt rok">
            <input
              disabled={form.formState.isSubmitting}
              type="checkbox"
              {...form.register("hidden")}
            />
          </Field>
        </section>
        <section className="form-section">
          <h3>Automatické načítání</h3>
          <Field
            label="URL přímého ZIPu"
            error={form.formState.errors.importUrl?.message}
          >
            <input
              disabled={form.formState.isSubmitting}
              type="url"
              {...form.register("importUrl")}
            />
          </Field>
          <Field
            label="Formát"
            error={form.formState.errors.importFormat?.message}
          >
            <select
              disabled={form.formState.isSubmitting}
              {...form.register("importFormat")}
            >
              <option value="cityvizor">Cityvizor CSV (ZIP)</option>
              <option value="internetstream">Internet Stream CSV (ZIP)</option>
            </select>
          </Field>
          <Field
            label="Interval v minutách"
            error={form.formState.errors.importPeriodMinutes?.message}
          >
            <input
              disabled={form.formState.isSubmitting}
              type="number"
              {...form.register("importPeriodMinutes")}
            />
          </Field>
          <Notice>
            Odstranění URL zdroj vypne. Worker kontroluje plán; uložení
            nespouští okamžitý import a nezaručuje přesnou minutu.
          </Notice>
        </section>
        <ErrorMessage error={error} />
        <footer>
          <Button disabled={form.formState.isSubmitting} onClick={close}>
            Zrušit
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={form.formState.isSubmitting}
          >
            Uložit rok
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
