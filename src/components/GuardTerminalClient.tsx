"use client";

import { useEffect, useState } from "react";
import { QrCode, UserPlus, Siren, CheckCircle2, XCircle, LogOut } from "lucide-react";
import { apiFetch } from "@/lib/client/api";
import { PortalNav } from "@/components/PortalNav";

interface WalkInLogItem {
  id: string;
  visitorName: string;
  purpose: string;
  targetBuilding: string;
  targetFlatNumber: string;
  vehicleNo: string | null;
  enteredAt: string;
  exitedAt: string | null;
}

interface AlertItem {
  id: string;
  alertType: string;
  location: string;
  descriptionSanitized: string;
  status: string;
  createdAt: string;
}

export function GuardTerminalClient({ role, fullName }: { role: string; fullName: string }) {
  const [qrInput, setQrInput] = useState("");
  const [verifyResult, setVerifyResult] = useState<{
    ok: boolean;
    message: string;
    details?: string;
  } | null>(null);

  const [walkIns, setWalkIns] = useState<WalkInLogItem[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  const [wName, setWName] = useState("");
  const [wPurpose, setWPurpose] = useState("Delivery");
  const [wBldg, setWBldg] = useState("1");
  const [wFlat, setWFlat] = useState("");
  const [wVeh, setWVeh] = useState("");

  const [aType, setAType] = useState("SECURITY");
  const [aLoc, setALoc] = useState("Main Gate");
  const [aDesc, setADesc] = useState("");

  async function loadGuardData() {
    const [wRes, aRes] = await Promise.all([
      apiFetch<{ logs?: WalkInLogItem[] }>("/api/guard/walk-in"),
      apiFetch<{ alerts?: AlertItem[] }>("/api/guard/alerts"),
    ]);
    if (wRes.ok && wRes.data.logs) setWalkIns(wRes.data.logs);
    if (aRes.ok && aRes.data.alerts) setAlerts(aRes.data.alerts);
  }

  useEffect(() => {
    void loadGuardData();
  }, []);

  async function handleVerifyQr(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch<{
      verified?: boolean;
      reason?: string;
      pass?: {
        passCode: string;
        visitorName: string;
        passType: string;
        buildingNo: string;
        wing: string;
        flatNumber: string;
        entryCount: number;
        maxEntries: number;
      };
      error?: string;
    }>("/api/guard/verify-pass", {
      method: "POST",
      body: JSON.stringify({ qrPayload: qrInput }),
    });

    if (!res.ok || !res.data.verified || !res.data.pass) {
      setVerifyResult({
        ok: false,
        message: `DENIED: ${res.data.reason ?? res.data.error ?? "Invalid QR Pass"}`,
      });
      return;
    }

    const p = res.data.pass;
    setVerifyResult({
      ok: true,
      message: `APPROVED: ${p.visitorName} (${p.passType})`,
      details: `Pass ${p.passCode} • Bldg ${p.buildingNo} (${p.wing}) Flat ${p.flatNumber} • Entry ${p.entryCount}/${p.maxEntries}`,
    });
    setQrInput("");
  }

  async function handleLogWalkIn(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/guard/walk-in", {
      method: "POST",
      body: JSON.stringify({
        visitorName: wName,
        purpose: wPurpose,
        targetBuilding: wBldg,
        targetFlatNumber: wFlat,
        vehicleNo: wVeh || undefined,
      }),
    });
    if (res.ok) {
      setWName("");
      setWFlat("");
      setWVeh("");
      await loadGuardData();
    }
  }

  async function handleMarkExit(logId: string) {
    await apiFetch("/api/guard/walk-in", {
      method: "PATCH",
      body: JSON.stringify({ logId }),
    });
    await loadGuardData();
  }

  async function handleTriggerAlert(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch("/api/guard/alerts", {
      method: "POST",
      body: JSON.stringify({
        alertType: aType,
        location: aLoc,
        description: aDesc,
      }),
    });
    if (res.ok) {
      setADesc("");
      await loadGuardData();
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <PortalNav role={role} fullName={fullName} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h1 className="text-xl font-bold text-amber-400">Main Gate Security Terminal</h1>
          <p className="text-xs text-slate-400">
            Least-privilege tablet terminal: QR pass verification, walk-in visitor log, &amp; emergency alerts only. Zero access to resident PII or society financials.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* QR Pass Verifier */}
          <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:col-span-6">
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <QrCode className="h-5 w-5 text-amber-400" />
              Verify Signed QR Gate Pass
            </h2>
            <form onSubmit={handleVerifyQr} className="space-y-3">
              <textarea
                rows={3}
                required
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder='Scan QR JSON payload or enter Pass Code (e.g. GP-2026-4120)'
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-sm text-white focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                Verify &amp; Admit Visitor
              </button>
            </form>

            {verifyResult && (
              <div
                className={`rounded-xl border p-4 ${
                  verifyResult.ok
                    ? "border-emerald-500/40 bg-emerald-950/60 text-emerald-200"
                    : "border-rose-500/40 bg-rose-950/60 text-rose-200"
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  {verifyResult.ok ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
                  <span>{verifyResult.message}</span>
                </div>
                {verifyResult.details && <p className="mt-1 text-xs">{verifyResult.details}</p>}
              </div>
            )}
          </section>

          {/* Emergency Alert Panel */}
          <section className="space-y-4 rounded-2xl border border-rose-900/60 bg-slate-900 p-6 lg:col-span-6">
            <h2 className="flex items-center gap-2 text-lg font-bold text-rose-400">
              <Siren className="h-5 w-5" />
              Trigger Emergency Alert
            </h2>
            <form onSubmit={handleTriggerAlert} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={aType}
                  onChange={(e) => setAType(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
                >
                  <option value="SECURITY">Security Breach</option>
                  <option value="FIRE">Fire Emergency</option>
                  <option value="MEDICAL">Medical Emergency</option>
                  <option value="LIFT_TRAP">Lift Entrapment</option>
                </select>
                <input
                  required
                  value={aLoc}
                  onChange={(e) => setALoc(e.target.value)}
                  placeholder="Location (e.g., Bldg 2 Lift)"
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
                />
              </div>
              <input
                required
                value={aDesc}
                onChange={(e) => setADesc(e.target.value)}
                placeholder="Brief alert description..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-rose-600 py-3 text-sm font-bold text-white hover:bg-rose-500"
              >
                Broadcast Emergency Alert
              </button>
            </form>

            {alerts.length > 0 && (
              <div className="space-y-2 pt-2">
                {alerts.slice(0, 3).map((al) => (
                  <div key={al.id} className="rounded-lg border border-rose-800/50 bg-rose-950/30 px-3 py-2 text-xs">
                    <span className="font-bold text-rose-300">{al.alertType}</span> @ {al.location}:{" "}
                    {al.descriptionSanitized}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Walk-In Visitor Logger */}
        <section className="grid gap-6 rounded-2xl border border-slate-800 bg-slate-900 p-6 lg:grid-cols-12">
          <form onSubmit={handleLogWalkIn} className="space-y-3 lg:col-span-5">
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <UserPlus className="h-5 w-5 text-amber-400" />
              Log Walk-In Visitor
            </h2>
            <input
              required
              value={wName}
              onChange={(e) => setWName(e.target.value)}
              placeholder="Visitor Name"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                value={wBldg}
                onChange={(e) => setWBldg(e.target.value)}
                placeholder="Bldg (1-4)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
              <input
                required
                value={wFlat}
                onChange={(e) => setWFlat(e.target.value)}
                placeholder="Flat #"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
              <input
                value={wVeh}
                onChange={(e) => setWVeh(e.target.value)}
                placeholder="Vehicle #"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              />
            </div>
            <input
              required
              value={wPurpose}
              onChange={(e) => setWPurpose(e.target.value)}
              placeholder="Purpose (Delivery / Guest / Courier)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-slate-100 py-2.5 text-sm font-bold text-slate-950 hover:bg-white"
            >
              Record Entry
            </button>
          </form>

          <div className="space-y-2 lg:col-span-7">
            <h3 className="text-sm font-semibold text-slate-300">Recent Walk-In Entries</h3>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {walkIns.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-white">{w.visitorName}</div>
                    <div className="text-slate-400">
                      Bldg {w.targetBuilding} • Flat {w.targetFlatNumber} • {w.purpose}
                    </div>
                  </div>
                  {w.exitedAt ? (
                    <span className="text-slate-500">Exited</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleMarkExit(w.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-amber-300 hover:bg-slate-800"
                    >
                      <LogOut className="h-3 w-3" /> Mark Exit
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
