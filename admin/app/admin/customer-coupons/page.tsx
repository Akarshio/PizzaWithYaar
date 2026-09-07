import CustomerCouponTable from "@/components/CustomerCouponTable";

export default function CustomerCouponsPage() {
  return (
    <div>
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">MANAGEMENT</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Customer Coupons</h1>
        <p className="mt-2 text-slate-600">Create and manage new-user and common coupons used only by the PizzaWithYaar customer app.</p>
      </div>
      <CustomerCouponTable />
    </div>
  );
}
