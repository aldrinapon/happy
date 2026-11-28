import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Happy core", description: "Happy's core view (built on the MIT APEX-UI by Reznikov Engineering)." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ background: "transparent" }}>{children}</body>
    </html>
  );
}
