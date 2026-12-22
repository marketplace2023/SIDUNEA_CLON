"use client";
import { useMutation } from "@tanstack/react-query";
import { fileOutput } from "@repo/contracts/customs/exchange";
import { Button } from "@repo/ui/components/button";
import { FormError, statusText } from "@/components/forms/fields";
import { api } from "@/lib/api/client";
import { saveFile } from "@/lib/files";

/** Descarga el registro en el XML que usa el sistema aduanero. */
export function XmlButton({ path, label }: { path: string; label: string }) {
  const download = useMutation({
    mutationFn: () => api(`/v1/customs/${path}/xml`, { schema: fileOutput }),
    onSuccess: (file) => saveFile(file.name, file.body, "application/xml"),
  });
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={download.isPending}
        onClick={() => download.mutate()}
      >
        {label}
      </Button>
      <FormError error={download.error ? statusText(download.error) : ""} />
    </div>
  );
}
