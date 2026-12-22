import LoyaltyCustomersTable from "@/components/LoyaltyCustomersTable";

export default function LoyaltyCustomersPage() {
  return (
    <div className="pwy-ui-polished-page">
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">CUSTOMER INSIGHTS</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Loyalty Customers</h1>
        <p className="mt-2 max-w-3xl text-zinc-500">
          Find your lowest-order, highest-order and most frequent customers, with outlet-wise filtering and direct phone access.
        </p>
      </div>
      <LoyaltyCustomersTable />
    </div>
  );
}
