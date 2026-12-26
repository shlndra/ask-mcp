import type { Metadata } from "next";
import { Source_Code_Pro, Source_Sans_3 } from "next/font/google";
import "./globals.css";

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-source-sans",
});

const sourceCodePro = Source_Code_Pro({
  subsets: ["latin"],
  variable: "--font-source-code-pro",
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
    <html lang="en" className={`${sourceSans.variable} ${sourceCodePro.variable}`}>
      <body className="min-h-screen antialiased selection:bg-[#1d4ed8]/20 selection:text-[#111827]">
        {children}
      </body>
    </html>
  );
}
