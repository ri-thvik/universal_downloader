import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { AppShell } from '@/components/app-shell';
import { app } from '@/lib/core/config';

export const metadata: Metadata = {
  title: `${app.name} — download video, audio and images`,
  description:
    'All-in-one media downloader for YouTube, Instagram, Pinterest, X, Facebook, Reddit, TikTok, Vimeo, Dailymotion, Twitch, SoundCloud and direct media links.',
  applicationName: app.name,
  robots: { index: true, follow: true },
};

/**
 * The theme class is applied before paint so switching between dark and light
 * never flashes a white screen.
 */
const themeBootstrap = `
(function () {
  try {
    var stored = localStorage.getItem('umd-theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var dark = stored ? stored !== 'light' : prefersDark;
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className="min-h-screen">
        <ThemeProvider>
          <AppShell>{children}</AppShell>
        </ThemeProvider>
      </body>
    </html>
  );
}
