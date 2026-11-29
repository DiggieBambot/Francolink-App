// src/app/(student)/placement-test/page.tsx
//
// First placement test for a language. Draws from the same randomised bank as
// the monthly level check (src/lib/level-test).

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import LevelTestFlow from "@/components/level-test/level-test-flow";
import { isLangCode } from "@/lib/level-test/bank";
import { getLevelStatus } from "@/lib/level-test/server";

const languageSlugMap: Record<string, string> = { fr: "french", es: "spanish", en: "english", de: "german" };

interface PlacementTestPageProps {
  searchParams: Promise<{ lang?: string }>;
}

export default async function PlacementTestPage({ searchParams }: PlacementTestPageProps) {
  const supabase = await createClient();
  const params = await searchParams;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: userData } = await supabase
    .from("users")
    .select("id, name, learning_language")
    .eq("id", user.id)
    .single();

  // Query param, then saved language, then French.
  const requested = params.lang || userData?.learning_language || "fr";
  const language = isLangCode(requested) ? requested : "fr";

  // Already placed in this language → straight to their course.
  const status = await getLevelStatus(user.id, language);
  if (status.placed) {
    const level = status.level?.toLowerCase() || "a1";
    redirect(`/learn/${languageSlugMap[language]}/${level}`);
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <LevelTestFlow
        kind="placement"
        lang={language}
        userName={userData?.name || "there"}
        currentLevel={null}
        nextAvailableAt={null}
      />
    </div>
  );
}
