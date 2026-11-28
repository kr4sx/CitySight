import { Suspense } from "react";
import { ScenariosPage } from "@/components/scenarios/ScenariosPage";
export const metadata = { title: "Scenarios" };
export default function Page() {
  return (
    <Suspense>
      <ScenariosPage />
    </Suspense>
  );
}
