"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Home,
  BookOpen,
  Gamepad2,
  Trophy,
  Video,
  Settings,
  Brain,
  Bot,
  Bell,
  PencilLine,
  History,
  CreditCard,
  LifeBuoy,
  MessageSquare,
  Users,
  LucideIcon,
} from "lucide-react";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

const navigationItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: Home },
  { label: "Learn", href: "/learn", icon: BookOpen },
  { label: "Games", href: "/games", icon: Gamepad2 },
  { label: "AI Tutor", href: "/student/ai-tutor", icon: Bot },
  { label: "Homework", href: "/student/homework", icon: PencilLine },
  { label: "Messages", href: "/messages", icon: MessageSquare },
  { label: "Sessions", href: "/student/sessions", icon: Video },
  // Live lessons with a human tutor: their own plan, separate from the app
  // plan. Lists every tutor the student has; finding a tutor starts there.
  { label: "Live lessons", href: "/student/live-lessons", icon: Users },
  { label: "Lessons Covered", href: "/student/history", icon: History },
  { label: "Leaderboard", href: "/student/leaderboard", icon: Trophy },
  { label: "Placement Test", href: "/placement-test", icon: Brain },
  { label: "My plan", href: "/student/subscription", icon: CreditCard },
  { label: "Notifications", href: "/notifications", icon: Bell },
  { label: "Help & support", href: "/support", icon: LifeBuoy },
  { label: "Settings", href: "/settings", icon: Settings },
];

export function StudentNavigation({ showAiTutor = true }: { showAiTutor?: boolean }) {
  const pathname = usePathname();
  const items = showAiTutor
    ? navigationItems
    : navigationItems.filter((item) => item.href !== "/student/ai-tutor");

  const isActive = (href: string): boolean => {
    if (href === "/dashboard") {
      return pathname === "/dashboard";
    }
    return pathname.startsWith(href);
  };

  return (
    <nav className="space-y-1">
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-3 mb-3">
        Menu
      </p>
      {items.map((item) => {
        const active = isActive(item.href);
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`
              flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all
              ${
                active
                  ? "bg-primary text-white shadow-sm"
                  : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
              }
            `}
          >
            <Icon
              className={`w-[18px] h-[18px] flex-shrink-0 ${
                active ? "text-white" : "text-gray-400"
              }`}
            />
            <span>{item.label}</span>
            {active && (
              <div className="ml-auto w-1.5 h-1.5 bg-white rounded-full" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
