import type { Metadata } from "next";
import { Fira_Code, Source_Sans_3 } from "next/font/google";
import "./globals.css";

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-source-sans",
  weight: ["400", "500", "600", "700"],
});

const firaCode = Fira_Code({
  subsets: ["latin"],
  variable: "--font-fira-code",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "ask-mcp — Model Context Protocol Q&A Server",
  description:
    "Stateless Streamable HTTP and stdio MCP server console allowing AI clients to ask grounded questions over curated knowledge corpora or public GitHub repositories.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${sourceSans.variable} ${firaCode.variable}`}>
      <body className="min-h-screen antialiased selection:bg-[#1d4ed8]/20 selection:text-[#111827]">
        {children}
      </body>
    </html>
  );
}
