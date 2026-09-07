import SalesReport from "@/components/SalesReport";

export default function SalesPage() {
  return (
    <div className="pwy-ui-polished-page">

      <div className="mb-8">

        <p className="text-sm font-semibold text-pink-600">
          REPORTS
        </p>

        <h1 className="mt-1 text-3xl font-bold text-zinc-900">
          Sales
        </h1>

        <p className="mt-2 text-zinc-500">
          Track revenue, orders and payment performance.
        </p>

      </div>

      <SalesReport />

    </div>
  );
}