import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Счётчик повторений — тренировки с камерой",
  description: "Поставь телефон, включи камеру: приложение само считает приседания и отжимания и следит за техникой.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0c1117",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="flex min-h-screen flex-col antialiased">
        <header className="border-b border-edge">
          <nav className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3">
            <Link href="/" className="text-lg font-bold">
              Счётчик <span className="text-lime">повторений</span>
            </Link>
            <Link
              href="/workout"
              className="rounded-full bg-lime px-4 py-2 text-sm font-semibold text-ink hover:bg-lime-dark"
            >
              Тренироваться
            </Link>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-edge px-4 py-4 text-center text-xs text-soft">
          Подсказки по технике, не медицинский совет.
        </footer>
      </body>
    </html>
  );
}
