import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "OpenSpy — Anti-Gatekeeping 3D Satellite Spot Finder",
  description:
    "Drop any travel screenshot, photo, or video frame to pinpoint public landmarks, cafés, beaches, and viewpoints on an interactive 3D satellite globe — powered by Publik AI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-[#06080c] text-[#e6edf3]`}
      >
        {children}
      </body>
    </html>
  );
}
