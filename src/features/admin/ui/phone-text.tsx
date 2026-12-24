import { formatPkMobile } from "@/lib/phone";

/** A phone number that keeps its order inside Urdu text. */
export function PhoneText({ phone }: { phone: string }) {
  return (
    <bdi dir="ltr" className="num whitespace-nowrap">
      {formatPkMobile(phone)}
    </bdi>
  );
}
