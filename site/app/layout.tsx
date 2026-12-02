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
  title: "Flipbook: make beats, not content",
  description:
    "Flipbook makes the videos from your FL Studio project, so you don't have to be a content creator. For Mac.",
  openGraph: {
    title: "Flipbook: make beats, not content",
    description:
      "Flipbook makes the videos from your FL Studio project, so you don't have to be a content creator. For Mac.",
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
