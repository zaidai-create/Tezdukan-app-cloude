import { redirect } from "next/navigation";

// The old name of App control: saved links keep working.
export default function Page() {
  redirect("/admin/control");
}
