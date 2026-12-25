"use client";

import { Download, Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { usePin } from "../lock/pin-gate";

/** Asks for the PIN, then fetches the file. Used by DownloadButton, which knows who may. */
export function FileButton({ href }: { href: string }) {
  const t = useTranslations("admin.files");
  const { ensurePin } = usePin();
  const [asking, setAsking] = useState(false);

  const take = async () => {
    setAsking(true);
    const allowed = await ensurePin();
    setAsking(false);
    if (!allowed) return;
    // A file, not a page: the browser fetches it, not the router.
    const link = document.createElement("a");
    link.href = href;
    link.download = "";
    link.click();
  };

  return (
    <Button
      variant="secondary"
      className="print:hidden"
      loading={asking}
      onClick={() => void take()}
    >
      <Download aria-hidden strokeWidth={1.75} />
      {t("excel")}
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
