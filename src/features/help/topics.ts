import {
  BadgePercent,
  Bike,
  CircleHelp,
  CircleX,
  type LucideIcon,
  PackageOpen,
  Phone,
  ShoppingCart,
  Store,
  TriangleAlert,
  UserPlus,
  UserRound,
  Wallet,
} from "lucide-react";

/** Who a help answer is for. */
export const helpAudiences = ["customers", "dukandars", "distributors"] as const;
export type HelpAudience = (typeof helpAudiences)[number];

/** Pictures a topic can have (a check in the database keeps to the same list). */
export const topicIcons = {
  help: CircleHelp,
  cart: ShoppingCart,
  delivery: Bike,
  cancel: CircleX,
  problem: TriangleAlert,
  money: Wallet,
  account: UserRound,
  dukan: Store,
  stock: PackageOpen,
  join: UserPlus,
  phone: Phone,
  offer: BadgePercent,
} as const satisfies Record<string, LucideIcon>;
export type TopicIcon = keyof typeof topicIcons;

export const isTopicIcon = (value: string): value is TopicIcon => value in topicIcons;
export const topicIcon = (value: string): LucideIcon =>
  isTopicIcon(value) ? topicIcons[value] : CircleHelp;
