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
  title: "Flipbook: you made the beat, now show people how",
  description:
    "Flipbook turns your FL Studio project into the how-I-made-this-beat video. For Mac.",
  openGraph: {
    title: "Flipbook: you made the beat, now show people how",
    description:
      "Flipbook turns your FL Studio project into the how-I-made-this-beat video. For Mac.",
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
