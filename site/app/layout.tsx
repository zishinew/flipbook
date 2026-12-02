import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// the same variable Geist the app and the videos use
const geist = localFont({
  src: "./Geist-wght.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Flipbook: from FL Studio to the For You page",
  description:
    "Open your FL Studio project, pick the drop, hit render. Flipbook does all the editing. For Mac.",
  openGraph: {
    title: "Flipbook: from FL Studio to the For You page",
    description:
      "Open your FL Studio project, pick the drop, hit render. Flipbook does all the editing. For Mac.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={geist.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
