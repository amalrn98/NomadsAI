import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "NomadsAI: describe a trip, get a day-by-day plan",
    template: "%s | NomadsAI",
  },
  description:
    "Write your trip in your own words. NomadsAI uses Google Gemini to turn it into a day-by-day itinerary you can check, share and refine.",
  applicationName: "NomadsAI",
  openGraph: {
    title: "NomadsAI",
    description: "Describe a trip in your own words and get a day-by-day plan written by Google Gemini.",
    type: "website",
    locale: "en_US",
  },
  twitter: { card: "summary", title: "NomadsAI" },
};

export const viewport: Viewport = {
  themeColor: "#060912",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
