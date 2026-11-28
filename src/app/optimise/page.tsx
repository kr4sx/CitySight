import { Suspense } from "react";
import { OptimisePage } from "@/components/optimise/OptimisePage";
export const metadata = { title: "Optimisation" };
export default function Page() {
  return (
    <Suspense>
      <OptimisePage />
    </Suspense>
  );
}
