import SendPushManager from "@/components/SendPushManager";

export default function SendPushPage() {
  return (
    <div>
      <div className="mb-7">
        <p className="text-sm font-semibold text-pink-600">CUSTOMER COMMUNICATION</p>
        <h1 className="mt-1 text-3xl font-bold text-zinc-900">Send Push</h1>
        <p className="mt-2 text-slate-600">Send one-time notifications or manage independent daily push schedules.</p>
      </div>
      <SendPushManager />
    </div>
  );
}
