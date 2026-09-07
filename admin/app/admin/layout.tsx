import Sidebar from "@/components/Sidebar";
import {
  AdminOutletProvider,
  AdminOutletSelector,
} from "@/components/AdminOutletProvider";

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AdminOutletProvider>
      <div className="min-h-screen bg-[#f7f3f7] text-[#241735]">
        <Sidebar />

        <main className="min-h-screen pl-64">
          <div className="pwy-admin-topbar sticky top-0 z-30 border-b border-[#e5d9e2] bg-[#f2ebf2]/95 px-8 py-4 backdrop-blur">
            <div className="flex justify-end">
              <AdminOutletSelector />
            </div>
          </div>

          <div className="p-8">
            {children}
          </div>
        </main>
      </div>
    </AdminOutletProvider>
  );
}
