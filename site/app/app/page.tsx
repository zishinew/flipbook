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
      <WebApp />
    </Shell>
  );
}
