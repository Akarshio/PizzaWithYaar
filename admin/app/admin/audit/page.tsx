import AuditTable from "@/components/AuditTable";

export default function AuditPage() {
  return (
    <div className="pwy-ui-polished-page">

      <div className="mb-8">

        <p className="text-sm font-semibold text-pink-600">
          SECURITY
        </p>

        <h1 className="mt-1 text-3xl font-bold text-zinc-900">
          Audit Logs
        </h1>

        <p className="mt-2 text-zinc-500">
          Owner-only system activity history.
        </p>

      </div>


      <AuditTable />

    </div>
  );
}