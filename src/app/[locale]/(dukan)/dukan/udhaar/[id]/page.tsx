import { UdhaarCustomerPage } from "@/features/udhaar/pages";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <UdhaarCustomerPage params={params} />;
}
