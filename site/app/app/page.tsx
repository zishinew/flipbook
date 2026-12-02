import type { Metadata } from "next";
import { Shell } from "@/components/Shell";
import { WebApp } from "@/components/WebApp";

export const metadata: Metadata = {
  title: "Flipbook in your browser",
  description: "Drop your FL Studio project. Get the video. Nothing gets uploaded.",
};

export default function AppPage() {
  return (
    <Shell base="/">
      <main className="px-5 pt-28 pb-24 sm:px-8 sm:pt-36">
        <WebApp />
      </main>
    </Shell>
  );
}
