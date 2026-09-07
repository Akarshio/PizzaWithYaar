import OutletsTable from "@/components/OutletsTable";

export default function OutletsPage() {
  return (
    <div className="pwy-ui-polished-page">
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">
          ADMINISTRATION
        </p>

        <h1 className="mt-1 text-3xl font-bold text-zinc-900">
          Outlets
        </h1>

        <p className="mt-2 text-zinc-500">
          Create and manage Pizza With Yaar outlets.
        </p>
      </div>

      <OutletsTable />
    </div>
  );
}
