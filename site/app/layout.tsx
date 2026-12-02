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
  title: "Flipbook: your beat, as a video",
  description:
    "Drop in your FL Studio project. Get the how-I-made-this-beat video. For Mac.",
  openGraph: {
    title: "Flipbook: your beat, as a video",
    description:
      "Drop in an FL Studio project. Get the video of how you made the beat.",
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
