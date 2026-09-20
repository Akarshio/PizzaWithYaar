import AnimatedHeroManager from "@/components/AnimatedHeroManager";

export default function AnimatedHeroPage() {
  return (
    <div>
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">CONTENT</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Animated Hero</h1>
        <p className="mt-2 text-zinc-500">
          Manage the customer home animated hero independently from festival banners.
        </p>
      </div>
      <AnimatedHeroManager />
    </div>
  );
}
