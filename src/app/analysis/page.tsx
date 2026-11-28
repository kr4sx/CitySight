import { Suspense } from "react";
import { AnalysisPage } from "@/components/analysis/AnalysisPage";
export const metadata = { title: "Analysis" };
export default function Page() {
  return (
    <Suspense>
      <AnalysisPage />
    </Suspense>
  );
}
