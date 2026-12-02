"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  FileText,
  Receipt,
  Wrench,
  CalendarCheck,
  QrCode,
  MessageSquare,
  Download,
  Upload,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/client/api";
import { PortalNav } from "@/components/PortalNav";

type TabId = "notices" | "billing" | "tickets" | "amenities" | "gatepass";

interface NoticeItem {
  id: string;
  title: string;
  summary: string;
  contentSanitized: string;
  category: string;
  classification: string;
  publishedAt: string;
  attachment: { originalName: string; signedUrl: string } | null;
}

interface BillItem {
  id: string;
  billNumber: string;
  billingMonth: string;
  flatLabel: string;
  baseCharge: number;
  sinkingFund: number;
  waterCharge: number;
  parkingCharge: number;
  penalty: number;
  totalAmount: number;
  status: string;
  dueDate: string;
  receiptSignedUrl: string | null;
}

interface TicketItem {
  id: string;
  ticketCode: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  descriptionSanitized: string;
  resolutionNoteSanitized: string | null;
  attachmentSignedUrl: string | null;
  createdAt: string;
}

interface BookingItem {
  id: string;
  amenity: string;
  startTime: string;
  endTime: string;
  status: string;
  isOwnFlat: boolean;
  purpose: string;
}

interface GatePassItem {
  id: string;
  passCode: string;
  visitorName: string;
  visitorPhoneMasked: string;
  passType: string;
  vehicleNo: string | null;
  status: string;
  validUntil: string;
  entryCount: number;
  maxEntries: number;
  qrDataUrl: string | null;
  qrPayload: string;
}

export function ResidentPortalClient({
  role,
  fullName,
  flatLabel,
}: {
  role: string;
  fullName: string;
  flatLabel: string | null;
}) {
  const [tab, setTab] = useState<TabId>("notices");
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [bills, setBills] = useState<BillItem[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [passes, setPasses] = useState<GatePassItem[]>([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Ticket form
  const [tTitle, setTTitle] = useState("");
  const [tCategory, setTCategory] = useState("PLUMBING");
  const [tPriority, setTPriority] = useState("MEDIUM");
  const [tDesc, setTDesc] = useState("");
  const [tFileId, setTFileId] = useState<string | undefined>(undefined);

  // Booking form
  const [bAmenity, setBAmenity] = useState("CLUBHOUSE");
  const [bStart, setBStart] = useState("");
  const [bEnd, setBEnd] = useState("");
  const [bPurpose, setBPurpose] = useState("");
  const [bGuests, setBGuests] = useState(10);

  // Gate pass form
  const [gName, setGName] = useState("");
  const [gPhone, setGPhone] = useState("");
  const [gType, setGType] = useState("VISITOR");
  const [gVehicle, setGVehicle] = useState("");
  const [gHours, setGHours] = useState(12);

  async function loadAll() {
    const [nRes, bRes, tRes, aRes, gRes] = await Promise.all([
      apiFetch<{ notices?: NoticeItem[] }>("/api/resident/notices"),
      apiFetch<{ bills?: BillItem[] }>("/api/resident/billing"),
      apiFetch<{ tickets?: TicketItem[] }>("/api/resident/tickets"),
      apiFetch<{ bookings?: BookingItem[] }>("/api/resident/amenities"),
      apiFetch<{ passes?: GatePassItem[] }>("/api/resident/gate-passes"),
    ]);
    if (nRes.ok && nRes.data.notices) setNotices(nRes.data.notices);
    if (bRes.ok && bRes.data.bills) setBills(bRes.data.bills);
    if (tRes.ok && tRes.data.tickets) setTickets(tRes.data.tickets);
    if (aRes.ok && aRes.data.bookings) setBookings(aRes.data.bookings);
    if (gRes.ok && gRes.data.passes) setPasses(gRes.data.passes);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg("");
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    form.append("resourceType", "TICKET");

    const res = await apiFetch<{ fileId?: string; error?: string }>("/api/files/upload", {
      method: "POST",
      body: form,
    });
    if (!res.ok || !res.data.fileId) {
      setErrorMsg(res.data.error ?? "Upload failed.");
      return;
    }
    setTFileId(res.data.fileId);
    setStatusMsg("Image verified (magic bytes + EXIF stripped) and stored privately.");
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    const res = await apiFetch<{ error?: string }>("/api/resident/tickets", {
      method: "POST",
      body: JSON.stringify({
        title: tTitle,
        category: tCategory,
        priority: tPriority,
        description: tDesc,
        attachmentFileId: tFileId,
      }),
    });
    if (!res.ok) {
      setErrorMsg(res.data.error ?? "Could not create helpdesk ticket.");
      return;
    }
    setTTitle("");
    setTDesc("");
    setTFileId(undefined);
    setStatusMsg("Helpdesk ticket submitted.");
    await loadAll();
  }

  async function handleBookAmenity(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    const res = await apiFetch<{ error?: string }>("/api/resident/amenities", {
      method: "POST",
      body: JSON.stringify({
        amenity: bAmenity,
        startTime: new Date(bStart).toISOString(),
        endTime: new Date(bEnd).toISOString(),
        purpose: bPurpose,
        guestCount: Number(bGuests),
      }),
    });
    if (!res.ok) {
      setErrorMsg(res.data.error ?? "Amenity booking failed.");
      return;
    }
    setBPurpose("");
    setStatusMsg("Amenity booked successfully.");
    await loadAll();
  }

  async function handleCancelBooking(bookingId: string) {
    await apiFetch("/api/resident/amenities", {
      method: "DELETE",
      body: JSON.stringify({ bookingId }),
    });
    await loadAll();
  }

  async function handleCreatePass(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    const res = await apiFetch<{ error?: string }>("/api/resident/gate-passes", {
      method: "POST",
      body: JSON.stringify({
        visitorName: gName,
        visitorPhone: gPhone,
        passType: gType,
        vehicleNo: gVehicle || undefined,
        validHours: Number(gHours),
        maxEntries: 1,
      }),
    });
    if (!res.ok) {
      setErrorMsg(res.data.error ?? "Failed to issue QR gate pass.");
      return;
    }
    setGName("");
    setGPhone("");
    setGVehicle("");
    setStatusMsg("Cryptographically signed HMAC-SHA256 QR Gate Pass issued.");
    await loadAll();
  }

  async function handleRevokePass(passId: string) {
    await apiFetch("/api/resident/gate-passes", {
      method: "PATCH",
      body: JSON.stringify({ passId }),
    });
    await loadAll();
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <PortalNav role={role} fullName={fullName} flatLabel={flatLabel} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Resident Self-Service Portal</h1>
            <p className="text-sm text-slate-600">
              {flatLabel ?? "Resident Unit"} &bull; All queries strictly isolated to your flat via server RBAC &amp; PostgreSQL RLS
            </p>
          </div>
          <Link
            href="/feedback"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <MessageSquare className="h-4 w-4" />
            WhatsApp Feedback &amp; Grievances
          </Link>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: "notices", label: "Notices & Bylaws", icon: FileText },
            { id: "billing", label: "Maintenance Ledger", icon: Receipt },
            { id: "tickets", label: "Helpdesk Tickets", icon: Wrench },
            { id: "amenities", label: "Amenity Booking", icon: CalendarCheck },
            { id: "gatepass", label: "QR Gate Passes", icon: QrCode },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as TabId)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  tab === item.id
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        {statusMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* TAB: Notices */}
        {tab === "notices" && (
          <section className="grid gap-4 md:grid-cols-2">
            {notices.map((n) => (
              <div key={n.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
                  <span>{n.category} &bull; {n.classification}</span>
                  <span>{new Date(n.publishedAt).toLocaleDateString("en-IN")}</span>
                </div>
                <h2 className="mt-2 text-base font-bold text-slate-900">{n.title}</h2>
                <p className="mt-1 text-sm text-slate-600">{n.summary}</p>
                {n.attachment && (
                  <a
                    href={n.attachment.signedUrl}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download {n.attachment.originalName} (60s signed URL)
                  </a>
                )}
              </div>
            ))}
          </section>
        )}

        {/* TAB: Billing */}
        {tab === "billing" && (
          <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bill #</th>
                  <th className="px-4 py-3">Month</th>
                  <th className="px-4 py-3">Breakdown (INR)</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bills.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-3 font-mono text-xs font-bold">{b.billNumber}</td>
                    <td className="px-4 py-3">{b.billingMonth}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      Base ₹{b.baseCharge} + Sinking ₹{b.sinkingFund} + Water ₹{b.waterCharge} + Parking ₹{b.parkingCharge}
                    </td>
                    <td className="px-4 py-3 font-bold">₹{b.totalAmount}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.status === "PAID"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {b.receiptSignedUrl ? (
                        <a href={b.receiptSignedUrl} className="text-xs font-semibold text-amber-700 underline">
                          Download (60s)
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">Pending</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* TAB: Helpdesk Tickets */}
        {tab === "tickets" && (
          <section className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreateTicket}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
            >
              <h2 className="text-base font-bold text-slate-900">Raise Helpdesk Ticket</h2>
              <input
                required
                value={tTitle}
                onChange={(e) => setTTitle(e.target.value)}
                placeholder="Short summary (e.g., Corridor tube light flickering)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={tCategory}
                  onChange={(e) => setTCategory(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="PLUMBING">Plumbing</option>
                  <option value="ELECTRICAL">Electrical</option>
                  <option value="LIFT">Lift</option>
                  <option value="CLEANLINESS">Cleanliness</option>
                  <option value="SECURITY">Security</option>
                  <option value="OTHER">Other</option>
                </select>
                <select
                  value={tPriority}
                  onChange={(e) => setTPriority(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
              </div>
              <textarea
                required
                rows={3}
                value={tDesc}
                onChange={(e) => setTDesc(e.target.value)}
                placeholder="Describe the issue..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                <span>{tFileId ? "Photo attached (EXIF stripped)" : "Attach JPEG/PNG (optional, EXIF stripped)"}</span>
                <input type="file" accept="image/jpeg,image/png" onChange={handleFileUpload} className="hidden" />
              </label>
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Submit Ticket
              </button>
            </form>

            <div className="space-y-3 lg:col-span-7">
              {tickets.map((t) => (
                <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-slate-700">{t.ticketCode}</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold">{t.status}</span>
                  </div>
                  <h3 className="mt-1 font-bold text-slate-900">{t.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{t.descriptionSanitized}</p>
                  {t.resolutionNoteSanitized && (
                    <p className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">
                      Resolution: {t.resolutionNoteSanitized}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB: Amenities */}
        {tab === "amenities" && (
          <section className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleBookAmenity}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
            >
              <h2 className="text-base font-bold text-slate-900">Book Society Amenity</h2>
              <p className="text-xs text-slate-500">Quota: max 2 upcoming bookings per flat. Double-booking blocked atomically.</p>
              <select
                value={bAmenity}
                onChange={(e) => setBAmenity(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="CLUBHOUSE">Clubhouse</option>
                <option value="GUEST_PARKING">Guest Parking</option>
                <option value="COMMUNITY_HALL">Community Hall</option>
              </select>
              <div className="grid gap-3">
                <input
                  type="datetime-local"
                  required
                  value={bStart}
                  onChange={(e) => setBStart(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="datetime-local"
                  required
                  value={bEnd}
                  onChange={(e) => setBEnd(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                required
                value={bPurpose}
                onChange={(e) => setBPurpose(e.target.value)}
                placeholder="Purpose (e.g., Family gathering)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                min={1}
                max={150}
                value={bGuests}
                onChange={(e) => setBGuests(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Confirm Booking
              </button>
            </form>

            <div className="space-y-3 lg:col-span-7">
              {bookings.map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                  <div>
                    <div className="text-xs font-bold text-amber-700">{b.amenity} &bull; {b.status}</div>
                    <div className="text-sm font-semibold text-slate-900">{b.purpose}</div>
                    <div className="text-xs text-slate-500">
                      {new Date(b.startTime).toLocaleString("en-IN")} &rarr; {new Date(b.endTime).toLocaleString("en-IN")}
                    </div>
                  </div>
                  {b.isOwnFlat && b.status === "CONFIRMED" && (
                    <button
                      type="button"
                      onClick={() => handleCancelBooking(b.id)}
                      className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB: QR Gate Passes */}
        {tab === "gatepass" && (
          <section className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreatePass}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
            >
              <h2 className="text-base font-bold text-slate-900">Issue HMAC-Signed QR Gate Pass</h2>
              <input
                required
                value={gName}
                onChange={(e) => setGName(e.target.value)}
                placeholder="Visitor / Domestic Help Name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                value={gPhone}
                onChange={(e) => setGPhone(e.target.value)}
                placeholder="Visitor Phone (+91...)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={gType}
                  onChange={(e) => setGType(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="VISITOR">Visitor</option>
                  <option value="DOMESTIC_HELP">Domestic Help</option>
                  <option value="DELIVERY">Delivery</option>
                  <option value="CONTRACTOR">Contractor</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={gHours}
                  onChange={(e) => setGHours(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  title="Validity in hours"
                />
              </div>
              <input
                value={gVehicle}
                onChange={(e) => setGVehicle(e.target.value)}
                placeholder="Vehicle No (optional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Generate Signed QR Pass
              </button>
            </form>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {passes.map((p) => (
                <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-slate-900">{p.passCode}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold">{p.status}</span>
                  </div>
                  <div className="mt-2 font-bold text-slate-900">{p.visitorName}</div>
                  <div className="text-xs text-slate-500">
                    {p.passType} &bull; Entries {p.entryCount}/{p.maxEntries}
                  </div>
                  {p.qrDataUrl && p.status === "ACTIVE" && (
                    <div className="mt-3 flex flex-col items-center rounded-xl bg-slate-50 p-3">
                      <img src={p.qrDataUrl} alt={`QR Pass ${p.passCode}`} className="h-36 w-36" />
                      <button
                        type="button"
                        onClick={() => handleRevokePass(p.id)}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Revoke Pass
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
