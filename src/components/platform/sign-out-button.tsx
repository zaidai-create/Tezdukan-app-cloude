"use client";

import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/features/auth/use-sign-out";

export function SignOutButton() {
  const t = useTranslations("common");
  const { signOut, signingOut } = useSignOut();
  return (
    <Button variant="secondary" size="lg" block loading={signingOut} onClick={signOut}>
      <LogOut aria-hidden className="rtl:-scale-x-100" />
      {t("signOut")}
    </Button>
  );
}
