import type { Metadata } from "next";
import "@/app/portal/portal.css";
import { ExemptionUploadApp } from "@/components/portal/exemption-upload-app";
import { getSiteContent } from "@/lib/content";

export const metadata: Metadata = {
  title: "Upload your exemption certificate",
  robots: { index: false, follow: false },
};

type Params = { params: Promise<{ token: string }> };

export default async function ExemptionUploadPage({ params }: Params) {
  const { token } = await params;
  const content = await getSiteContent();
  return (
    <div className="portal-shell">
      <div className="portal">
        <main className="portal-main">
          <ExemptionUploadApp brandName={content.brandName} logoUrl={content.logoUrl} token={token} />
        </main>
      </div>
    </div>
  );
}
