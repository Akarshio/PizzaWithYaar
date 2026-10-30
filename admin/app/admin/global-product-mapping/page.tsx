import GlobalProductMappingCoverage from "@/components/GlobalProductMappingCoverage";

export default function GlobalProductMappingPage() {
  return (
    <div className="pwy-ui-polished-page">
      <div className="mb-8">
        <p className="text-sm font-semibold text-pink-600">CATALOG GOVERNANCE</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Global Product Mapping</h1>
        <p className="mt-2 text-zinc-500">
          Owner-only coverage review and audited mapping actions for All Outlets coupon product targets.
        </p>
      </div>
      <GlobalProductMappingCoverage />
    </div>
  );
}
