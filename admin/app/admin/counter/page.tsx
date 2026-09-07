import CounterStaffTable from "@/components/CounterStaffTable";

export default function CounterStaffPage() {
  return (
    <div className="pwy-ui-polished-page">
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">
          ADMINISTRATION
        </p>

        <h1 className="mt-1 text-3xl font-bold text-zinc-900">
          Counter Staff
        </h1>

        <p className="mt-2 text-zinc-500">
          Owner-only management of counter accounts, passwords and sessions.
        </p>
      </div>

      <CounterStaffTable />
    </div>
  );
}
