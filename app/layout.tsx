import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Project Cortex',
  description:
    'Local-first cognitive architecture workbench and autonomous Minecraft agent console built for offline operation with Ollama and SQLite.',
  openGraph: {
    title: 'Project Cortex',
    description:
      'Local-first cognitive architecture workbench and autonomous Minecraft agent console built for offline operation with Ollama and SQLite.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Project Cortex',
    description:
      'Local-first cognitive architecture workbench and autonomous Minecraft agent console built for offline operation with Ollama and SQLite.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#080B10] text-[#EEF2F7] antialiased" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
