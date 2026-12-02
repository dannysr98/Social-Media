import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "Social Studio",
  description: "Create AI images and videos and post them to your social accounts.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
