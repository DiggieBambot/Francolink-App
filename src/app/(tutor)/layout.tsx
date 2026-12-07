import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { ActivityPinger } from "@/components/analytics/activity-pinger";
import { AttributionCapture } from "@/components/analytics/attribution";
import {
  LayoutDashboard,
  Users,
  BookOpen,
  Video,
  Calendar,
  Settings,
  DollarSign,
  ArrowLeft,
} from "lucide-react";
import { TutorSidebar } from "@/components/tutor/tutor-sidebar";
import { MobileSidebar } from "@/components/shared/mobile-sidebar";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { DiggieChat } from "@/components/shared/diggie-chat";
import { Flame } from "lucide-react";
import { LeonLogo } from "@/components/brand/leon-logo";

function serviceClient() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

export const metadata = {
  title: "Tutor Dashboard | Francolink",
  description: "Manage your students and lessons on Francolink",
};

export default async function TutorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: userData } = await supabase
    .from("users")
    .select("role, name, email, avatar_url, commission_balance, tutor_plan")
    .eq("id", user.id)
    .single();

  if (userData?.role !== "TUTOR" && userData?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  // A tutor here is one of two things, and the sidebar should say which.
  // Everyone can teach students they brought themselves; only an accepted
  // FrancoLink tutor gets a public listing, bookings and per-lesson pay.
  const [{ data: flProfile }, { data: flApplication }, { data: coaching }] = await Promise.all([
    supabase
      .from("tutor_public_profiles")
      .select("approval_status, is_public, accepts_bookings")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("tutor_applications")
      .select("status")
      .eq("applicant_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // TCF/TEF coaching (20261208_coaching.sql). RLS hides the row from
    // everyone, so ask with the service role; only the answer leaves here.
    serviceClient()
      .from("coaching_settings")
      .select("coach_user_id")
      .eq("id", 1)
      .maybeSingle(),
  ]);
  const isCoach = userData?.role === "ADMIN" || coaching?.coach_user_id === user.id;

  // Someone an admin has set up counts as a member even before they publish —
  // otherwise they'd have no way to reach the editor to finish their profile.
  const isFrancolinkTutor =
    Boolean(flProfile) || flApplication?.status === "accepted";
  const applicationOpen = ["new", "reviewing", "interviewing"].includes(
    flApplication?.status ?? ""
  );

  // Icons are passed by NAME (string) — Server Components can't hand component
  // functions to the client TutorSidebar.
  const groups = [
    {
      label: "Teaching",
      items: [
        { name: "Dashboard", href: "/tutor", icon: "LayoutDashboard" },
        { name: "My Students", href: "/tutor/students", icon: "Users" },
        { name: "Messages", href: "/messages", icon: "MessageSquare" },
        { name: "Lessons", href: "/tutor/lessons", icon: "BookOpen" },
        { name: "Live Sessions", href: "/tutor/sessions", icon: "Video" },
        { name: "Homework", href: "/tutor/homework", icon: "PencilLine" },
        { name: "Schedule", href: "/tutor/schedule", icon: "Calendar" },
        ...(isCoach ? [{ name: "Coaching", href: "/tutor/coaching", icon: "GraduationCap" }] : []),
      ],
    },
    // Public profile is always listed: the sidebar is a layout, which Next
    // doesn't re-render on client navigation, so it can lag behind an
    // acceptance. The editor itself shows "apply first" to non-members.
    {
      label: isFrancolinkTutor ? "FrancoLink tutor" : "Earning opportunity",
      items: [
        ...(isFrancolinkTutor
          ? []
          : [
              {
                name: applicationOpen ? "Application pending" : "Become a FrancoLink tutor",
                href: "/tutor/apply",
                icon: "Sparkles",
              },
            ]),
        { name: "Public profile", href: "/tutor/public-profile", icon: "Globe" },
        { name: "Availability", href: "/tutor/availability", icon: "CalendarClock" },
      ],
    },
    {
      label: "Account",
      items: [
        { name: "Commissions", href: "/tutor/commisions", icon: "DollarSign" },
        { name: "Help & support", href: "/tutor/support", icon: "LifeBuoy" },
        { name: "Settings", href: "/tutor/settings", icon: "Settings" },
      ],
    },
  ];

  const commissionBalance = Number(userData?.commission_balance || 0);

  const sidebarContent = (
    <>
      {/* Logo */}
      <div className="h-16 flex items-center px-5 border-b border-gray-100">
        <Link href="/tutor" className="flex items-center group">
          <LeonLogo size="md" className="group-hover:scale-[1.02] transition-transform" />
        </Link>
      </div>

      <TutorSidebar
        groups={groups}
        userName={userData?.name || "Tutor"}
        userEmail={userData?.email || user.email || ""}
        avatarUrl={userData?.avatar_url}
        tutorPlan={userData?.tutor_plan}
      />
    </>
  );

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 bg-white border-r border-gray-100 flex-col z-50 shadow-sm">
        {sidebarContent}
      </aside>

      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-40 bg-white border-b border-gray-100 shadow-sm">
        <div className="flex items-center justify-between h-14 px-4">
          <div className="flex items-center gap-3">
            <MobileSidebar>{sidebarContent}</MobileSidebar>
            <Link href="/tutor" className="flex items-center">
              <LeonLogo size="sm" />
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <NotificationBell inboxHref={null} />
            {commissionBalance > 0 && (
              <Link
                href="/tutor/commissions"
                className="flex items-center gap-1 bg-green-50 text-green-700 px-2.5 py-1 rounded-lg text-xs font-bold"
              >
                <DollarSign className="w-3.5 h-3.5" />
                {commissionBalance.toFixed(2)}
              </Link>
            )}
            <Link
              href="/dashboard"
              className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-primary transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Student
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="lg:pl-64">
        <div className="hidden lg:flex sticky top-0 z-30 h-14 items-center justify-end px-8 bg-white/90 backdrop-blur border-b border-gray-100">
          <NotificationBell inboxHref={null} />
        </div>
        <main className="min-h-screen p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
      <ActivityPinger />
      <AttributionCapture />
      <DiggieChat />
    </div>
  );
}