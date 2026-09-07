import AdminUsersTable from "@/components/AdminUsersTable";

export default function UsersPage() {
  return (
    <div className="pwy-ui-polished-page">

      <div className="mb-8">

        <p className="text-sm font-semibold text-pink-600">
          ADMINISTRATION
        </p>

        <h1 className="mt-1 text-3xl font-bold text-zinc-900">
          Staff & Access
        </h1>

        <p className="mt-2 text-zinc-500">
          Manage owner and manager accounts and their access.
        </p>

      </div>


      <AdminUsersTable />

    </div>
  );
}