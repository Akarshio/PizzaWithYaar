import FeaturedCollectionsManager from '@/components/FeaturedCollectionsManager';

export default function FeaturedCollectionsPage() {
  return (
    <div>
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">CONTENT</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Featured Collections</h1>
        <p className="mt-2 text-zinc-500">
          Control which curated collections appear on the customer Home screen and configure each collection&apos;s isolated promotion.
        </p>
      </div>
      <FeaturedCollectionsManager />
    </div>
  );
}
