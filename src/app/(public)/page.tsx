import Link from "next/link";
import {
  ShieldCheck,
  PhoneCall,
  FileText,
  Lock,
  Building2,
  Users,
  CheckCircle2,
  MessageSquare,
  Camera,
  Award,
} from "lucide-react";
import { withRlsContext } from "@/lib/db/prisma";
import { SITE_LAST_UPDATED } from "@/lib/site-meta";
import { PublicInquiryForm } from "@/components/PublicInquiryForm";

const OFFICIAL_CIRCULARS = [
  {
    title: "TriArch DS PMC Appointment Letter (27 Nov 2026)",
    file: "/documents/PMC_Appointment_Letter.pdf?v=20261203",
    tag: "PMC Letter",
  },
  {
    title: "2nd SGBM Minutes of Meeting (22 Nov 2026)",
    file: "/documents/2nd_SGBM_Minutes.pdf",
    tag: "2nd SGBM MoM",
  },
  {
    title: "2nd SGBM Notice (PMC Selection)",
    file: "/documents/2nd_SGBM_Notice.pdf",
    tag: "SGBM Notice",
  },
  {
    title: "PMC Evaluation Comparative Chart",
    file: "/documents/PMC_Evaluation_Comparative_Chart.jpg",
    tag: "PMC 2026",
  },
  {
    title: "1st SGBM Minutes of Meeting",
    file: "/documents/Ashiana Society SGBM MoM.pdf",
    tag: "1st SGBM MoM",
  },
  {
    title: "2nd AGM Notice & Annual Report",
    file: "/documents/2nd_AGM_Notice_Annual_Report.pdf",
    tag: "AGM",
  },
  {
    title: "PMC Tender Notice",
    file: "/documents/PMC_Tender_Notice.pdf",
    tag: "Tender",
  },
  {
    title: "Society Registration Certificate",
    file: "/documents/Society_Registration_Certificate.png",
    tag: "Statutory",
  },
];

const SGBM_2_PHOTOS = [
  { src: "/images/sgbm-2/sgbm-2-01.jpg", caption: "Welcome address & PMC session kickoff (57 members present)" },
  { src: "/images/sgbm-2/sgbm-2-02.jpg", caption: "Society members attending at Shri Siddhivinayak Mandir Hall" },
  { src: "/images/sgbm-2/sgbm-2-03.jpg", caption: "Managing Committee & Scrutiny Committee dais" },
  { src: "/images/sgbm-2/sgbm-2-04.jpg", caption: "PMC architectural redevelopment concept presentation" },
  { src: "/images/sgbm-2/sgbm-2-05.jpg", caption: "Technical & redevelopment feasibility overview" },
  { src: "/images/sgbm-2/sgbm-2-06.jpg", caption: "Proposal contents & project timeline briefing" },
  { src: "/images/sgbm-2/sgbm-2-07.jpg", caption: "Members reviewing PMC proposal slides & Q&A" },
  { src: "/images/sgbm-2/sgbm-2-08.jpg", caption: "Managing Committee & members during deliberations" },
  { src: "/images/sgbm-2/sgbm-2-09.jpg", caption: "PMC speaker addressing member queries on redevelopment" },
  { src: "/images/sgbm-2/sgbm-2-10.jpg", caption: "Detailed project elevation & layout presentation" },
  { src: "/images/sgbm-2/sgbm-2-11.jpg", caption: "NOCs & statutory permissions checklist presentation" },
  { src: "/images/sgbm-2/sgbm-2-12.jpg", caption: "Amenities & redevelopment scope walkthrough" },
  { src: "/images/sgbm-2/sgbm-2-13.jpg", caption: "Full hall participation prior to unanimous PMC resolution" },
];

const MANAGING_COMMITTEE = [
  { role: "Chairman", name: "Shri. Narayan Balaji Borude", initials: "NB" },
  { role: "Vice Chairman", name: "Shri. Kishor Manohar Pendharkar", initials: "KP" },
  { role: "Secretary", name: "Shri. Sanjay Dnyaneshwar Dhumal", initials: "SD" },
  { role: "Joint Secretary", name: "Shri. Manoj Durgadas Kulkarni", initials: "MK" },
  { role: "Treasurer", name: "Shri. Haribhau Narayanrao Dhanukar", initials: "HD" },
  { role: "Joint Treasurer", name: "Shri. Prakash Ganesh Joshi", initials: "PJ" },
];

async function getPublicPortalData() {
  try {
    return await withRlsContext({ role: "ANONYMOUS" }, async (tx) => {
      const notices = await tx.notice.findMany({
        where: { classification: "PUBLIC_CIRCULAR" },
        orderBy: [{ isPinned: "desc" }, { publishedAt: "desc" }],
        take: 6,
      });
      const communityUpdates = await tx.feedbackTicket.findMany({
        where: { isPublicToSociety: true },
        orderBy: { updatedAt: "desc" },
        take: 4,
        select: {
          ticketCode: true,
          category: true,
          status: true,
          description: true,
          updatedAt: true,
        },
      });
      return { notices, communityUpdates };
    });
  } catch {
    return { notices: [], communityUpdates: [] };
  }
}

export default async function PublicHomePage() {
  const { notices, communityUpdates } = await getPublicPortalData();
  const websiteLastUpdated = process.env.NEXT_PUBLIC_SITE_LAST_UPDATED || SITE_LAST_UPDATED;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-slate-950 font-black">
              A
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">Ashiana Co-Operative Housing Society Ltd.</h1>
              <p className="text-xs text-slate-400">
                Type AL-6, Bldg No 1 to 4, Sector 5, Airoli, Navi Mumbai 400708
              </p>
            </div>
          </div>
          <nav className="flex flex-wrap items-center gap-2 text-sm">
            <a
              href="/documents/2nd_SGBM_Minutes.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              <FileText className="h-4 w-4" />
              2nd SGBM MoM
            </a>
            <a href="#circulars" className="rounded-lg px-3 py-1.5 text-slate-300 hover:bg-slate-800 hover:text-white">
              Circulars
            </a>
            <a href="#sgbm-gallery" className="rounded-lg px-3 py-1.5 text-slate-300 hover:bg-slate-800 hover:text-white">
              2nd SGBM Gallery
            </a>
            <a href="#guidelines" className="rounded-lg px-3 py-1.5 text-slate-300 hover:bg-slate-800 hover:text-white">
              Gate Security
            </a>
            <a href="#inquiry" className="rounded-lg px-3 py-1.5 text-slate-300 hover:bg-slate-800 hover:text-white">
              Visitor Pre-Reg
            </a>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400"
            >
              <Lock className="h-4 w-4" />
              Portal Sign In
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-slate-900 text-white">
        <img
          src="/images/hero-bg.jpg"
          alt="Ashiana Society Sector 5 Airoli"
          className="absolute inset-0 h-full w-full object-cover opacity-20"
        />
        <div className="relative mx-auto grid max-w-7xl gap-8 px-4 py-14 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-5">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
              <ShieldCheck className="h-4 w-4" />
              Zero-Trust Transparency &amp; Society Portal • Reg No: N.B.O.M/CIDCO/HSG(TC)10786/D.R.
            </span>
            <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              Official Digital Hub for Ashiana Society Members &amp; Security
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              Access verified redevelopment circulars, maintenance ledgers, amenity bookings, HMAC-signed visitor QR passes, and our WhatsApp-synced Resident Feedback Portal.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/resident"
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                <Building2 className="h-4 w-4" />
                Resident Portal
              </Link>
              <Link
                href="/feedback"
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-5 py-2.5 text-sm font-semibold text-emerald-200 hover:bg-emerald-500/20"
              >
                <MessageSquare className="h-4 w-4" />
                Submit Feedback (WhatsApp Sync)
              </Link>
              <Link
                href="/guard"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-600 bg-slate-800/80 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
              >
                Gate Guard Terminal
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-700 bg-slate-950/85 p-6 backdrop-blur">
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-amber-400">
                <PhoneCall className="h-4 w-4" />
                Quick Project Info &amp; Society Desk
              </h3>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Authority</dt>
                  <dd className="font-semibold text-white">NMMC / CIDCO</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">PMC Status</dt>
                  <dd className="font-semibold text-emerald-300">TriArch D.S Appointed (22 Nov 2026)</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Total SGBM</dt>
                  <dd className="font-semibold text-white">2</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Total AGM</dt>
                  <dd className="font-semibold text-white">2</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Last SGBM</dt>
                  <dd className="font-semibold text-white">22 Nov 2026</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Next SGBM</dt>
                  <dd className="font-semibold text-white">To Be Updated</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Last AGM</dt>
                  <dd className="font-semibold text-white">14 Jun 2026</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Next AGM</dt>
                  <dd className="font-semibold text-white">To Be Updated</dd>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1.5">
                  <dt className="text-slate-400">Website Last Updated</dt>
                  <dd className="font-semibold text-amber-300">{websiteLastUpdated}</dd>
                </div>
                <div className="flex justify-between pt-0.5">
                  <dt className="text-slate-400">Emergency (Fire/Med/Pol)</dt>
                  <dd className="font-semibold text-rose-300">101 / 108 / 112</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-12 px-4 py-12">
        {/* 2nd SGBM Resolution Banner */}
        <section className="rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50 via-white to-slate-50 p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
                <Award className="h-3.5 w-3.5" />
                2nd Special General Body Meeting (22 Nov 2026) &bull; 57 Members Present
              </span>
              <h2 className="text-xl font-extrabold text-slate-900">
                PMC Appointed: TriArch DS (TriArch Design Studio)
              </h2>
              <p className="max-w-3xl text-sm text-slate-700">
                Following presentations by Atul Patel Architect, Rajesh RC, and TriArch DS at Shri Siddhivinayak Mandir Hall, Sector 5, Airoli, members unanimously approved Resolutions 1, 2, and 3 appointing <strong>TriArch DS (M/s. TriArch Design Studio)</strong> as Project Management Consultant (PMC). The formal Letter of Appointment (Ref. No. ASHIANA/PMC/006/2026-27) was issued on <strong>27 Nov 2026</strong>, authorizing execution of the Service Agreement and feasibility deliverables.
              </p>
            </div>
            <div className="flex flex-wrap shrink-0 items-center gap-2.5">
              <a
                href="/documents/PMC_Appointment_Letter.pdf?v=20261203"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400"
              >
                <FileText className="h-4 w-4" />
                View PMC Appointment Letter (PDF)
              </a>
              <a
                href="/documents/2nd_SGBM_Minutes.pdf"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <FileText className="h-4 w-4 text-amber-400" />
                Download Signed 2nd SGBM Minutes (PDF)
              </a>
            </div>
          </div>
        </section>

        {/* Redevelopment Activity Tracker */}
        <section id="tracker" className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center -rotate-6 select-none font-serif text-3xl sm:text-5xl font-bold tracking-[0.18em] text-emerald-950/[0.04]"
          >
            ASHIANA CHS &bull; SECTION 79A
          </div>
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Redevelopment Activity Tracker</h2>
              <p className="text-sm text-slate-600">
                Aligned with Section 79A of the MCS Act &bull; Website Last Updated: <strong>{websiteLastUpdated}</strong>
              </p>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              2 of 6 Phases Completed (33%) &bull; PMC: TriArch DS
            </span>
          </div>
          <div className="relative z-10 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-emerald-700 via-emerald-500 to-amber-500" />
          </div>
          <div className="relative z-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {[
              { step: "1", title: "Society Initiation", desc: "Member Consent & SGBM Resolutions", state: "Completed" },
              { step: "2", title: "PMC Appointment", desc: "Selected & Appointed TriArch D.S (27 Nov 2026)", state: "Completed" },
              { step: "3", title: "Feasibility Report", desc: "Technical & Financial Feasibility Study", state: "Awaiting Soon" },
              { step: "4", title: "Developer Selection", desc: "Tendering & Selecting Builder Partner", state: "Upcoming" },
              { step: "5", title: "Agreements & NOCs", desc: "Development Agreement & Municipal NOCs", state: "Upcoming" },
              { step: "6", title: "Reconstruction", desc: "Demolition, Construction & Handover", state: "Upcoming" },
            ].map((m) => (
              <div
                key={m.step}
                className={`rounded-xl border p-3.5 ${
                  m.state === "Completed"
                    ? "border-emerald-200 bg-emerald-50/70"
                    : m.state === "Awaiting Soon"
                      ? "border-amber-300 bg-amber-50"
                      : "border-slate-200 bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-slate-500">STEP {m.step}</span>
                  <span
                    className={
                      m.state === "Completed"
                        ? "text-emerald-700"
                        : m.state === "Awaiting Soon"
                          ? "text-amber-800"
                          : "text-slate-500"
                    }
                  >
                    {m.state}
                  </span>
                </div>
                <h3 className="mt-1 text-sm font-bold text-slate-900">{m.title}</h3>
                <p className="mt-1 text-xs text-slate-600">{m.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Public Circulars & Documents Log (SGBM) */}
        <section id="circulars" className="space-y-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Public Circulars &amp; Redevelopment Documents</h2>
            <p className="text-sm text-slate-600">
              Read-only transparency repository aligned with Section 79A of the MCS Act.
            </p>
          </div>

          {notices.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              {notices.map((n) => (
                <article key={n.id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
                    <span>{n.category}</span>
                    <span>{new Date(n.publishedAt).toLocaleDateString("en-IN")}</span>
                  </div>
                  <h3 className="mt-1 font-bold text-slate-900">{n.title}</h3>
                  <p className="mt-1 text-sm text-slate-700">{n.summary}</p>
                </article>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs space-y-3">
            <h3 className="text-base font-bold text-slate-900">Documents Log &rsaquo; SGBM</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-600">02 Aug 2026</span>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">Completed</span>
                </div>
                <h4 className="mt-1 font-bold text-slate-900">1st SGBM (Special General Body Meeting)</h4>
                <p className="mt-1 text-xs text-slate-600">
                  Unanimously approved in-principle redevelopment plan and formed the Redevelopment Sub-Committee.
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <a href="/documents/Ashiana%20Society%20SGBM%20MoM.pdf" target="_blank" rel="noopener noreferrer" className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white">
                    Minutes (PDF)
                  </a>
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-600">22 Nov 2026</span>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">Completed</span>
                </div>
                <h4 className="mt-1 font-bold text-slate-900">2nd SGBM (Special General Body Meeting)</h4>
                <p className="mt-1 text-xs text-slate-700">
                  57 members attended presentations by 3 shortlisted PMCs and unanimously appointed TriArch DS (TriArch Design Studio) as PMC.
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <a href="/documents/2nd_SGBM_Notice.pdf" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800">
                    Notice
                  </a>
                  <a href="/documents/2nd_SGBM_Minutes.pdf" target="_blank" rel="noopener noreferrer" className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white">
                    Minutes (PDF)
                  </a>
                  <a href="/documents/PMC_Appointment_Letter.pdf?v=20261203" target="_blank" rel="noopener noreferrer" className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white">
                    Appointment Letter
                  </a>
                  <a href="/documents/PMC_Evaluation_Comparative_Chart.jpg" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800">
                    PMC Chart
                  </a>
                  <a href="#sgbm-gallery" className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950">
                    Photos (13)
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {OFFICIAL_CIRCULARS.map((doc) => (
              <a
                key={doc.file}
                href={doc.file}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-amber-400 hover:shadow-md"
              >
                <div className="space-y-1">
                  <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    {doc.tag}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">{doc.title}</h3>
                </div>
                <FileText className="h-5 w-5 shrink-0 text-amber-600" />
              </a>
            ))}
          </div>
        </section>

        {/* 2nd SGBM Photo Gallery (EXIF/GPS Metadata Stripped) */}
        <section id="sgbm-gallery" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
                <Camera className="h-5 w-5 text-amber-600" />
                2nd SGBM Photo Gallery (22 Nov 2026)
              </h2>
              <p className="text-sm text-slate-600">
                Shri Siddhivinayak Mandir Hall, Sector 5, Airoli &bull; 57 Members Present &bull; Unanimous Appointment of TriArch D.S as PMC
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SGBM_2_PHOTOS.map((photo, idx) => (
              <figure
                key={photo.src}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition hover:shadow-md"
              >
                <a href={photo.src} target="_blank" rel="noopener noreferrer" className="block aspect-[4/3] overflow-hidden bg-slate-100">
                  <img
                    src={photo.src}
                    alt={photo.caption}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 hover:scale-[1.02]"
                  />
                </a>
                <figcaption className="px-4 py-3 text-xs font-medium text-slate-700">
                  <span className="mr-1.5 font-bold text-amber-700">#{idx + 1}</span>
                  {photo.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        {/* Community-Wide Resolved Feedback (Zero PII) */}
        {communityUpdates.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">Community-Wide Grievance Updates</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {communityUpdates.map((item) => (
                <div key={item.ticketCode} className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-slate-700">{item.ticketCode}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-slate-700">{item.description}</p>
                  <p className="mt-2 text-[11px] text-slate-400">
                    Category: {item.category.replace(/_/g, " ")} • Resident identity masked
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Gate Security Guidelines & Managing Committee */}
        <section id="guidelines" className="grid gap-8 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <ShieldCheck className="h-5 w-5 text-amber-600" />
              Gate Security Guidelines
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-700">
              <li>1. Visitors must present a resident-issued HMAC-SHA256 QR Gate Pass or log walk-in entry at the main gate.</li>
              <li>2. Delivery personnel and contractors are logged with target wing/flat number and exit timestamp.</li>
              <li>3. Security guards never have access to resident phone numbers, financial ledgers, or personal records.</li>
              <li>4. Emergency alerts (Fire, Medical, Lift Trap) trigger immediate Committee notification.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <Users className="h-5 w-5 text-amber-600" />
              Managing Committee
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {MANAGING_COMMITTEE.map((m) => (
                <div key={m.name} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-amber-400">
                    {m.initials}
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-amber-700">{m.role}</div>
                    <div className="text-xs font-bold text-slate-900">{m.name}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Get In Touch & Public Inquiry / Visitor Pre-Registration */}
        <section id="inquiry" className="grid gap-8 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-5">
            <h2 className="text-xl font-bold text-slate-900">Get In Touch</h2>
            <p className="text-sm text-slate-600">
              Reach out to the Ashiana CHS Managing Committee via official email or our WhatsApp-synced Resident Feedback Portal.
            </p>
            <div className="space-y-3 text-sm">
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <div className="text-xs font-semibold uppercase text-slate-500">Office Address</div>
                <div className="mt-1 font-medium text-slate-900">
                  Ashiana Co-Operative Housing Society Ltd., Type AL-6, Bldg No 1 to 4, Cond No 3, Sec 5, Airoli, Navi Mumbai 400708
                </div>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <div className="text-xs font-semibold uppercase text-slate-500">Meeting Hours</div>
                <div className="mt-1 font-medium text-slate-900">Sundays: 10:00 AM – 12:30 PM (Society Office)</div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <div className="text-xs font-semibold uppercase text-emerald-800">Email Address or WhatsApp</div>
                <div className="mt-1">
                  <a href="mailto:committee@ashianasociety.com" className="font-bold text-slate-900 underline">
                    committee@ashianasociety.com
                  </a>
                </div>
              </div>
            </div>
          </div>
          <div className="lg:col-span-7">
            <PublicInquiryForm />
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white pt-6 pb-28 text-center text-xs text-slate-500">
        &copy; {new Date().getFullYear()} Ashiana Co-Operative Housing Society Ltd., Sector 5, Airoli, Navi Mumbai. Contact: committee@ashianasociety.com
      </footer>

      {/* Fixed Watermarked Redevelopment Activity Tracker */}
      <aside
        aria-label="Redevelopment Activity Tracker"
        className="fixed bottom-3 left-1/2 z-40 w-[min(860px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-emerald-950/15 border-t-2 border-t-amber-500/80 bg-white/75 px-3.5 py-2.5 shadow-lg backdrop-blur-md opacity-85 transition hover:bg-white/95 hover:opacity-100"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center select-none font-serif text-lg font-bold tracking-[0.22em] text-emerald-950/[0.06]"
        >
          ASHIANA CHS &bull; SEC 79A
        </div>
        <div className="relative z-10 mb-1.5 flex items-center justify-between gap-2">
          <a href="#tracker" className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-emerald-950">
            <span className="h-2 w-2 rounded-full bg-emerald-600 ring-4 ring-emerald-500/20" />
            <span>Redevelopment Activity Tracker</span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              2/6 &bull; 33%
            </span>
          </a>
          <a href="#tracker" className="text-[11px] font-semibold text-emerald-900 underline-offset-2 hover:underline">
            Details
          </a>
        </div>
        <div className="relative z-10 grid grid-cols-6 gap-1.5">
          {[
            { num: "✓", label: "Initiation", state: "done" },
            { num: "✓", label: "PMC", state: "done" },
            { num: "3", label: "Feasibility", state: "next" },
            { num: "4", label: "Developer", state: "todo" },
            { num: "5", label: "NOCs", state: "todo" },
            { num: "6", label: "Handover", state: "todo" },
          ].map((s) => (
            <a
              key={s.label}
              href="#tracker"
              className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-[11px] font-semibold ${
                s.state === "done"
                  ? "border-emerald-300/70 bg-emerald-50/85 text-emerald-800"
                  : s.state === "next"
                    ? "border-amber-400/80 bg-amber-50/90 text-amber-900 font-bold"
                    : "border-slate-300/60 bg-white/70 text-slate-600"
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                  s.state === "done"
                    ? "bg-emerald-700 text-white"
                    : s.state === "next"
                      ? "bg-amber-600 text-white"
                      : "bg-slate-200 text-slate-700"
                }`}
              >
                {s.num}
              </span>
              <span className="hidden truncate sm:inline">{s.label}</span>
            </a>
          ))}
        </div>
      </aside>
    </div>
  );
}
