import { Suspense } from "react";
import { DataSourcesPage } from "@/components/sources/DataSourcesPage";
export const metadata = { title: "Data sources" };
export default function Page() {
  return (
    <Suspense>
      <DataSourcesPage />
    </Suspense>
  );
}
