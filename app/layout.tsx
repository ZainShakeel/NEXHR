import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "NexHR — HR, Attendance & Payroll", template: "%s · NexHR" },
  description: "NexHR is a complete HRMS: employee records, attendance, leave, payroll, recruitment, performance and more.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={inter.className}>{children}</body>
    </html>
  );
}
