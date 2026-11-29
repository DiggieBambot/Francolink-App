// Monthly level check: a fresh, randomised level test whose result becomes the
// student's level (linked from the monthly progress email).
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isLangCode } from "@/lib/level-test/bank";
import { getLevelStatus } from "@/lib/level-test/server";
import LevelTestFlow from "@/components/level-test/level-test-flow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Monthly level check" };

export default async function LevelCheckPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/student/level-check");

  const params = await searchParams;
  const { data: profile } = await supabase.from("users").select("name, learning_language").eq("id", user.id).single();
  const lang = isLangCode(params.lang) ? params.lang : isLangCode(profile?.learning_language) ? profile.learning_language : "fr";

  const status = await getLevelStatus(user.id, lang);
  // Never placed in this language: the first test is the placement test.
  if (!status.placed) redirect(`/placement-test?lang=${lang}`);

  return (
    <div className="min-h-screen bg-gray-50">
      <LevelTestFlow
        kind="monthly"
        lang={lang}
        userName={(profile?.name || "there").split(/\s+/)[0]}
        currentLevel={status.level}
        nextAvailableAt={status.nextAvailableAt}
      />
    </div>
  );
}
