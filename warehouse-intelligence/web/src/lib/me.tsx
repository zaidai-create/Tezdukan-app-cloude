import { createContext, useContext } from "react";
import { today } from "./say.ts";

export interface Me {
  person: { id: string; name: string; role: "owner" | "supervisor" | "worker" | "viewer"; language: "en" | "ur"; badge_tag: number | null };
  can: string[];
  site: { name: string; timezone: string; language: string; work_start: string; work_end: string; work_days: number[] };
  here: { started_at: string } | null;
  on: { whatsapp: boolean; cloud: boolean; push: string | null; recorder: boolean };
  demo?: boolean;
}

export const MeContext = createContext<Me | null>(null);
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("nobody is signed in");
  return me;
}
/** Hides what a person may not do. The rule itself is checked in the database. */
export function useMay(): (action: string) => boolean {
  const { can } = useMe();
  return (action) => can.includes(action);
}

/** Where a thing is shown. */
export function addressOf(type: string | null | undefined, id: string | null | undefined): string | null {
  if (!type || !id) return null;
  const page: Record<string, string> = {
    carton: "/carton/",
    product: "/stock/",
    invoice: "/bills/",
    receiving: "/in/",
    dispatch: "/out/",
    person: "/people/",
    supplier: "/suppliers/",
    camera: "/cameras/",
    movement: "/movement/",
    case: "/check/",
  };
  if (page[type]) return page[type] + id;
  if (type === "document") return `/bills?paper=${id}`;
  if (type === "model") return "/learning";
  if (type === "stock_count") return "/count";
  if (type === "zone") return `/map?place=${id}`;
  return null;
}
export const dayPath = (day: string) => (day === today() ? "/reports" : `/reports/${day}`);
