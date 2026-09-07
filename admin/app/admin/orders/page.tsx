import OrdersTable from "@/components/OrdersTable";

export default function OrdersPage() {
  return (
    <div className="pwy-ui-polished-page">
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">
          MANAGEMENT
        </p>

        <h1 className="mt-1 text-3xl font-bold text-zinc-900">
          Orders
        </h1>

        <p className="mt-2 text-zinc-500">
          View all customer orders.
        </p>
      </div>

      <OrdersTable />
    </div>
  );
}