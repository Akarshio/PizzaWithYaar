import FestivalsTable from "@/components/FestivalsTable";

export default function FestivalsPage() {
  return (
    <div>
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">CONTENT</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Festivals</h1>
        <p className="mt-2 text-zinc-500">
          Schedule festival campaigns, control artwork and let the customer app switch automatically by time and priority.
        </p>
      </div>
      <FestivalsTable />
    </div>
  );
}
