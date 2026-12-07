// Outside the (student) group on purpose, like /private-rate: that layout
// sends anyone signed out to /login and drops the pay link they came from.

import { Logo } from "@/components/layout";

export default function CoachingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-200 bg-white">
        <div className="max-w-2xl mx-auto px-4 py-3">
          <Logo size="sm" />
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-10">{children}</main>
    </div>
  );
}
