"use client";

import { Download, Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** The list on screen as a file for Excel or Google Sheets, with the same filters. */
export function DownloadButton({ href }: { href: string }) {
  const t = useTranslations("admin.files");
  return (
    <Button asChild variant="secondary" className="print:hidden">
      {/* A file, not a page: the router must not fetch it. */}
      <a href={href} download>
        <Download aria-hidden strokeWidth={1.75} />
        {t("excel")}
      </a>
    </Button>
  );
}

/** The browser's own print window, which also saves a PDF. */
export function PrintButton() {
  const t = useTranslations("admin.files");
  return (
    <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
      <Printer aria-hidden strokeWidth={1.75} />
      {t("print")}
    </Button>
  );
}
