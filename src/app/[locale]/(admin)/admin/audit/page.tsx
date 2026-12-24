import { redirect } from "next/navigation";

// The old name of Activity: saved links keep working.
export default function Page() {
  redirect("/admin/activity");
}
