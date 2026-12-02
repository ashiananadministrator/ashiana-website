import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ashiana Society Portal | Zero-Trust Residential Management",
  description:
    "Official digital portal for Ashiana Co-Operative Housing Society Ltd., Sector 5, Airoli, Navi Mumbai.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;

  return (
    <html lang="en" data-csp-nonce={nonce}>
      <body className="min-h-screen antialiased selection:bg-amber-200 selection:text-slate-900">
        {children}
      </body>
    </html>
  );
}
