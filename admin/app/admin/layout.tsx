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
      <div className="min-h-screen bg-zinc-100">
        <Sidebar />

        <main className="min-h-screen pl-64">
          <div className="sticky top-0 z-30 border-b border-zinc-200 bg-zinc-100/95 px-8 py-4 backdrop-blur">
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
