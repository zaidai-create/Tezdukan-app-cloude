import { Phone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { telHref } from "@/lib/contact";
import { formatPkMobile } from "@/lib/phone";
import type { Member } from "../core/shapes";
import { PhoneText } from "./phone-text";

/** Who works at a dukan or a distributor. A name opens the person; one tap calls. */
export async function MemberList({ members, empty }: { members: Member[]; empty: string }) {
  const [t, roles] = await Promise.all([getTranslations("admin"), getTranslations("members")]);
  if (members.length === 0) {
    return <p className="px-4 pb-5 text-base text-muted lg:px-5">{empty}</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
      {members.map((member, index) => {
        const tel = telHref(member.phone);
        const name = member.name || (member.phone ? formatPkMobile(member.phone) : "–");
        const role = roles.has(member.role as "owner")
          ? roles(member.role as "owner")
          : member.role;
        const words = (
          <>
            <span
              dir="auto"
              className="block truncate match-parent text-base font-semibold text-ink"
            >
              {name}
            </span>
            <span className="num block truncate text-sm text-muted">
              {role}
              {member.name && member.phone ? (
                <>
                  {" · "}
                  <PhoneText phone={member.phone} />
                </>
              ) : null}
            </span>
          </>
        );
        return (
          <li
            key={member.user_id ?? `${member.phone}-${index}`}
            className="flex min-h-16 items-center gap-3 px-4 py-2.5 lg:px-5"
          >
            <Avatar className="size-10">
              <AvatarFallback name={name} />
            </Avatar>
            {member.user_id ? (
              <Link
                href={`/admin/users/${member.user_id}`}
                className="min-w-0 flex-1 rounded-md outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {words}
              </Link>
            ) : (
              <span className="min-w-0 flex-1">{words}</span>
            )}
            {member.status === "active" ? null : (
              <StatusBadge tone="warning">
                {member.status === "invited" ? t("list.invited") : t("status.suspended")}
              </StatusBadge>
            )}
            {tel ? (
              <a
                href={tel}
                aria-label={`${t("list.call")}: ${name}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Phone aria-hidden className="size-5" strokeWidth={1.75} />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
