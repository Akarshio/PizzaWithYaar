import OutletCodControl from "@/components/OutletCodControl";

export default function OutletCodControlPage() {
  return (
    <div className="pwy-ui-polished-page">
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">OPERATIONS CONTROL</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Outlet COD Control</h1>
        <p className="mt-2 max-w-3xl text-zinc-500">
          Schedule temporary Cash on Delivery restrictions independently for each outlet. Existing orders and individual customer COD eligibility remain separate.
        </p>
      </div>
      <OutletCodControl />
    </div>
  );
}
