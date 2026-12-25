import {
  CircleCheck,
  CircleDashed,
  CircleX,
  ClipboardCheck,
  Crown,
  Footprints,
  Handshake,
  Hourglass,
  type LucideIcon,
  MessageSquareShare,
  Moon,
  NotebookPen,
  Phone,
  PhoneCall,
  Repeat,
  Settings2,
  Sprout,
  Store,
  UserRoundPlus,
  UserRoundX,
  Warehouse,
} from "lucide-react";
import type { StatusTone } from "@/components/ui/status-badge";
import type { TileColour } from "../ui/panel";
import type { CustomerGroup, LeadStage, NoteLine, TaskKind } from "./schemas";

/** One picture and one colour for each word of the CRM, the same on every screen. */
export const stageIcons: Record<LeadStage, LucideIcon> = {
  new: CircleDashed,
  contacted: PhoneCall,
  visited: Footprints,
  agreed: Handshake,
  registered: ClipboardCheck,
  live: Store,
  lost: CircleX,
};

export const stageTones: Record<LeadStage, StatusTone> = {
  new: "neutral",
  contacted: "warning",
  visited: "warning",
  agreed: "warning",
  registered: "warning",
  live: "success",
  lost: "danger",
};

export const kindIcons = { dukan: Store, distributor: Warehouse } as const;

export const taskIcons: Record<TaskKind, LucideIcon> = {
  call: Phone,
  whatsapp: MessageSquareShare,
  visit: Footprints,
  other: NotebookPen,
};

export const noteIcons: Record<NoteLine["kind"], LucideIcon> = {
  call: Phone,
  whatsapp: MessageSquareShare,
  visit: Footprints,
  note: NotebookPen,
  done: CircleCheck,
  system: Settings2,
};

export const groupLooks: Record<CustomerGroup, { icon: LucideIcon; colour: TileColour }> = {
  best: { icon: Crown, colour: "amber" },
  regular: { icon: Repeat, colour: "green" },
  new: { icon: Sprout, colour: "teal" },
  sometimes: { icon: Hourglass, colour: "ocean" },
  quiet: { icon: Moon, colour: "plum" },
  lost: { icon: UserRoundX, colour: "brick" },
  never: { icon: UserRoundPlus, colour: "teal" },
};
