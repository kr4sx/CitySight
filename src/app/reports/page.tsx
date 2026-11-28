import { Suspense } from "react";
import { ReportsPage } from "@/components/reports/ReportsPage";
export const metadata = { title: "Reports" };
export default function Page() {
  return (
    <Suspense>
      <ReportsPage />
    </Suspense>
  );
}
