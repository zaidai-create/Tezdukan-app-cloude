import "server-only";
import { publicEnv } from "@/lib/env";
import { androidRelease } from "@/lib/app-release";
import { getPlatform } from "./config";

/** How people reach the team: what the control panel says, else the number the app came with. */
export type SupportContact = {
  whatsapp: string | null;
  phone: string | null;
  email: string | null;
  hours: string | null;
};

export async function getSupportContact(): Promise<SupportContact> {
  const { support } = await getPlatform();
  return {
    whatsapp: support.whatsapp ?? builtInSupport.whatsapp,
    phone: support.phone,
    email: support.email,
    hours: support.hours,
  };
}

export const builtInSupport: SupportContact = {
  whatsapp: publicEnv.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? null,
  phone: null,
  email: null,
  hours: null,
};

export type AndroidRelease = {
  code: number;
  name: string;
  url: string;
  /** Older apps than this one must update before they can go on. */
  minCode: number;
};

/** The Android app people should have. A newer one in the code wins over an old setting. */
export async function getAndroidRelease(): Promise<AndroidRelease> {
  const { android } = await getPlatform();
  const set = android.latest_code !== null && android.latest_code >= androidRelease.versionCode;
  return {
    code: set ? (android.latest_code ?? androidRelease.versionCode) : androidRelease.versionCode,
    name: (set ? android.latest_name : null) ?? androidRelease.versionName,
    url: (set ? android.download_url : null) ?? androidRelease.path,
    minCode: android.min_code ?? 0,
  };
}
