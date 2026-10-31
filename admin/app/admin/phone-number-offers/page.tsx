import PhoneNumberOfferTable from "@/components/PhoneNumberOfferTable";

export default function PhoneNumberOffersPage() {
  return (
    <div>
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">PROMOTIONS</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Phone Number Offers</h1>
        <p className="mt-2 text-slate-600">Manage automatic discounts based on the authenticated customer's verified registered phone number.</p>
      </div>
      <PhoneNumberOfferTable />
    </div>
  );
}
