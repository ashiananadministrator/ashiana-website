"use client";

import { useEffect, useState } from "react";
import {
  MessageSquare,
  Send,
  Upload,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Smartphone,
  Globe,
} from "lucide-react";
import { apiFetch } from "@/lib/client/api";
import { PortalNav } from "@/components/PortalNav";

interface FeedbackCommentItem {
  id: string;
  source: "WEB" | "WHATSAPP";
  body: string;
  isCommitteeNote: boolean;
  authorLabel: string;
  createdAt: string;
}

interface FeedbackTicketItem {
  id: string;
  ticketCode: string;
  unitLabel: string;
  isOwnFlat: boolean;
  source: "WEB" | "WHATSAPP";
  category: string;
  urgency: string;
  description: string;
  status: string;
  whatsappSyncStatus: "PENDING" | "SENT" | "FAILED";
  isPublicToSociety: boolean;
  attachmentSignedUrl: string | null;
  createdAt: string;
  comments: FeedbackCommentItem[];
}

export function FeedbackPortalClient({
  role,
  fullName,
  flatLabel,
}: {
  role: string;
  fullName: string;
  flatLabel: string | null;
}) {
  const [tickets, setTickets] = useState<FeedbackTicketItem[]>([]);
  const [category, setCategory] = useState("MAINTENANCE");
  const [urgency, setUrgency] = useState("MEDIUM");
  const [description, setDescription] = useState("");
  const [attachmentFileId, setAttachmentFileId] = useState<string | undefined>(undefined);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadTickets() {
    const res = await apiFetch<{ tickets?: FeedbackTicketItem[] }>("/api/feedback");
    if (res.ok && res.data.tickets) {
      setTickets(res.data.tickets);
    }
  }

  useEffect(() => {
    void loadTickets();
  }, []);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg("");
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    form.append("resourceType", "FEEDBACK");

    const res = await apiFetch<{ fileId?: string; error?: string }>("/api/files/upload", {
      method: "POST",
      body: form,
    });
    if (!res.ok || !res.data.fileId) {
      setErrorMsg(res.data.error ?? "Failed to upload photo.");
      return;
    }
    setAttachmentFileId(res.data.fileId);
    setStatusMsg("Photo validated (magic bytes + EXIF GPS stripped) and stored privately.");
  }

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    setSubmitting(true);

    const res = await apiFetch<{
      ticket?: { ticketCode: string };
      whatsappSync?: { syncStatus: string; error?: string };
      error?: string;
    }>("/api/feedback", {
      method: "POST",
      body: JSON.stringify({
        category,
        urgency,
        description,
        attachmentFileId,
      }),
    });

    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.data.error ?? "Unable to submit feedback.");
      return;
    }

    const code = res.data.ticket?.ticketCode ?? "";
    const sync = res.data.whatsappSync?.syncStatus ?? "PENDING";
    setDescription("");
    setAttachmentFileId(undefined);
    setStatusMsg(
      sync === "SENT"
        ? `Ticket ${code} saved and synced to the Ashiana Managing Committee WhatsApp Group.`
        : `Ticket ${code} saved securely on the portal. WhatsApp group sync queued (${sync}).`
    );
    await loadTickets();
  }

  async function handleAddComment(ticketId: string) {
    const body = (commentDrafts[ticketId] ?? "").trim();
    if (body.length < 2) return;
    const res = await apiFetch<{ error?: string }>(`/api/feedback/${ticketId}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    if (!res.ok) {
      setErrorMsg(res.data.error ?? "Could not add reply.");
      return;
    }
    setCommentDrafts((prev) => ({ ...prev, [ticketId]: "" }));
    await loadTickets();
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <PortalNav role={role} fullName={fullName} flatLabel={flatLabel} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-slate-900 to-slate-800 p-6 text-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
                <MessageSquare className="h-3.5 w-3.5" />
                Bi-Directional WhatsApp Group Sync Enabled
              </span>
              <h1 className="mt-2 text-2xl font-bold">Resident Feedback &amp; Grievance Portal</h1>
              <p className="mt-1 text-sm text-slate-300">
                Submissions sync to the Ashiana Society Managing Committee WhatsApp Group (phone numbers masked; unit wing/flat shown only).
              </p>
            </div>
            <div className="rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-xs text-slate-300">
              <div>Rate Limit: 3/hour &amp; 10/day per flat</div>
              <div className="mt-1 text-emerald-300">Sanitized via DOMPurify &amp; EXIF-stripped</div>
            </div>
          </div>
        </div>

        {statusMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900">
            {errorMsg}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Submit Feedback Form */}
          <form
            onSubmit={handleSubmitFeedback}
            className="h-fit space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-5"
          >
            <h2 className="text-lg font-bold text-slate-900">Submit New Feedback / Grievance</h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-cat">
                  Category
                </label>
                <select
                  id="fb-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="SECURITY">Security</option>
                  <option value="CLEANLINESS">Cleanliness</option>
                  <option value="WATER_SUPPLY">Water Supply</option>
                  <option value="REDEVELOPMENT">Redevelopment</option>
                  <option value="GENERAL">General</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-urg">
                  Urgency
                </label>
                <select
                  id="fb-urg"
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-desc">
                Description
              </label>
              <textarea
                id="fb-desc"
                rows={4}
                required
                minLength={10}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your feedback or grievance clearly..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2.5 text-xs text-slate-600 hover:bg-slate-50">
              <Upload className="h-4 w-4" />
              <span>
                {attachmentFileId
                  ? "Sanitized photo attached (ready)"
                  : "Optional Photo (JPEG/PNG — EXIF/GPS stripped)"}
              </span>
              <input type="file" accept="image/jpeg,image/png" onChange={handlePhotoUpload} className="hidden" />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {submitting ? "Submitting & Syncing..." : "Submit & Sync to Committee WhatsApp"}
            </button>
          </form>

          {/* Live Ticket Feed */}
          <div className="space-y-4 lg:col-span-7">
            <h2 className="text-lg font-bold text-slate-900">Your Flat &amp; Public Society Tickets</h2>
            {tickets.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No feedback tickets found yet.
              </div>
            ) : (
              tickets.map((t) => (
                <article key={t.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{t.ticketCode}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                        {t.category.replace(/_/g, " ")}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                          t.source === "WHATSAPP"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-sky-100 text-sky-800"
                        }`}
                      >
                        {t.source === "WHATSAPP" ? (
                          <Smartphone className="h-3 w-3" />
                        ) : (
                          <Globe className="h-3 w-3" />
                        )}
                        {t.source === "WHATSAPP" ? "Submitted via WhatsApp" : "Submitted via Web"}
                      </span>
                      {t.isPublicToSociety && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                          Public Society Update
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                        t.status === "RESOLVED"
                          ? "bg-emerald-100 text-emerald-800"
                          : t.status === "IN_PROGRESS"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-200 text-slate-800"
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-slate-800">{t.description}</p>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>{t.unitLabel}</span>
                    <span className="inline-flex items-center gap-1">
                      {t.whatsappSyncStatus === "SENT" && (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          WhatsApp Group Synced
                        </>
                      )}
                      {t.whatsappSyncStatus === "PENDING" && (
                        <>
                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                          WhatsApp Sync Pending
                        </>
                      )}
                      {t.whatsappSyncStatus === "FAILED" && (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                          WhatsApp Sync Queued for Admin Retry
                        </>
                      )}
                    </span>
                  </div>

                  {t.attachmentSignedUrl && (
                    <a
                      href={t.attachmentSignedUrl}
                      className="mt-2 inline-block text-xs font-semibold text-amber-700 underline"
                    >
                      Download Attachment (60s signed URL)
                    </a>
                  )}

                  {/* Comments / Committee Resolution Notes */}
                  {t.comments.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                      {t.comments.map((c) => (
                        <div
                          key={c.id}
                          className={`rounded-xl px-3 py-2 text-xs ${
                            c.isCommitteeNote
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-950"
                              : "bg-slate-50 text-slate-700"
                          }`}
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span>
                              {c.authorLabel} ({c.source})
                            </span>
                            <span className="text-[11px] font-normal text-slate-500">
                              {new Date(c.createdAt).toLocaleString("en-IN")}
                            </span>
                          </div>
                          <p className="mt-1">{c.body}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {t.isOwnFlat && (
                    <div className="mt-3 flex gap-2">
                      <input
                        value={commentDrafts[t.id] ?? ""}
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                        placeholder="Add follow-up note..."
                        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-slate-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(t.id)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Reply
                      </button>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
