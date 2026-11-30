import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { Section, SectionHeading, CtaButton } from "@/components/site/ui";
import { appUrl } from "@/lib/site/hosts";
import { cn } from "@/lib/utils";
import { JsonLd } from "@/components/site/json-ld";
import { subscriptionCourseSchema, breadcrumbSchema } from "@/lib/site/schema";
import { getFeaturesConfig } from "@/lib/config/settings";
import { withoutTutorCopy } from "@/lib/ai/tutor-copy";

// The plan lists follow the AI tutor switch in Admin → Settings → AI. The page
// is otherwise static, so re-render it every few minutes to pick up a flip
// without a deploy.
export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { aiTutorEnabled } = await getFeaturesConfig();
  return {
    title: "Pricing",
    description: `FrancoLink pricing: a free plan to get started, Premium for unlimited CEFR lessons${
      aiTutorEnabled ? " and AI practice" : ""
    }, and Premium+ for the full experience. Live tutor lessons are priced by each tutor.`,
    alternates: { canonical: "/pricing" },
  };
}

// Prices are also rendered inside the app's own pricing page, which owns
// checkout and currency conversion. This page is the public shop window —
// keep the two in sync when prices change.
interface Plan {
  name: string;
  tagline: string;
  monthly: string;
  note: string;
  badge?: string;
  highlighted?: boolean;
  features: [string, boolean][];
  cta: string;
}

const PLANS: Plan[] = [
  {
    name: "Free",
    tagline: "Try it before you pay",
    monthly: "$0",
    note: "Free forever",
    features: [
      ["1 lesson per day", true],
      ["Unit 1 free forever", true],
      ["Basic progress tracking", true],
      ["All levels (A1–C2)", false],
      ["AI conversation tutor", false],
      ["Offline mode", false],
      ["Live tutor lessons (separate plan)", false],
    ],
    cta: "Create a free account",
  },
  {
    name: "Premium",
    tagline: "Unlock everything",
    monthly: "$5.00",
    note: "billed yearly at $59.99 (save 37%) · or $7.99 month to month",
    highlighted: true,
    badge: "Most popular",
    features: [
      ["Unlimited app lessons", true],
      ["All levels (A1–C2)", true],
      ["Advanced progress tracking", true],
      ["3 h of AI tutoring a month (15 min a day)", true],
      ["Offline mode", true],
      ["Priority support", true],
      ["Live tutor lessons (separate plan)", false],
    ],
    cta: "Go Premium",
  },
  {
    name: "Premium+",
    tagline: "The full experience",
    monthly: "$10.00",
    note: "billed yearly at $119.99 (save 33%) · or $14.99 month to month",
    badge: "Best value",
    features: [
      ["Everything in Premium", true],
      ["10 h of AI tutoring a month (45 min a day)", true],
      ["Advanced pronunciation analysis", true],
      ["Offline mode", true],
      ["Priority support", true],
      ["Live tutor lessons (separate plan)", false],
    ],
    cta: "Go Premium+",
  },
];

export default async function SitePricingPage() {
  const { aiTutorEnabled } = await getFeaturesConfig();

  return (
    <>
      {/* The subscription as a priced Course. The offers below mirror the
          numbers in PLANS above — when prices change, change both. */}
      <JsonLd
        schema={[
          subscriptionCourseSchema(),
          breadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "Pricing", path: "/pricing" },
          ]),
        ]}
      />
      <div className="bg-primary-50 border-b border-primary-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 text-center">
          <h1 className="font-heading font-extrabold text-4xl sm:text-5xl text-primary tracking-tight">
            Simple pricing
          </h1>
          <p className="mt-5 text-lg text-gray-600 max-w-2xl mx-auto">
            One subscription covers the whole app — lessons, games,
            homework{aiTutorEnabled ? " and AI practice" : " and practice"}. Live lessons with a tutor are a separate plan — a starter
            pack or a weekly lesson plan, <a href="#live-lessons" className="font-semibold text-primary underline underline-offset-4">below</a>.
          </p>
        </div>
      </div>

      <Section>
        <div className="grid gap-6 lg:grid-cols-3 items-start">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={cn(
                "relative p-8 rounded-3xl border shadow-soft",
                plan.highlighted
                  ? "bg-primary text-white border-primary lg:-mt-4 lg:pb-12 shadow-hard"
                  : "bg-white border-gray-100"
              )}
            >
              {plan.badge && (
                <span className="absolute -top-3 left-8 px-3 py-1 rounded-full bg-secondary text-primary-900 text-xs font-bold uppercase tracking-wide">
                  {plan.badge}
                </span>
              )}

              <h2
                className={cn(
                  "font-heading font-extrabold text-2xl",
                  plan.highlighted ? "text-white" : "text-primary"
                )}
              >
                {plan.name}
              </h2>
              <p
                className={cn(
                  "text-sm mt-1",
                  plan.highlighted ? "text-primary-100" : "text-gray-500"
                )}
              >
                {plan.tagline}
              </p>

              <p className="mt-6 flex items-baseline gap-1">
                <span
                  className={cn(
                    "font-heading font-extrabold text-4xl",
                    plan.highlighted ? "text-white" : "text-primary"
                  )}
                >
                  {plan.monthly}
                </span>
                <span
                  className={cn(
                    "text-sm",
                    plan.highlighted ? "text-primary-100" : "text-gray-500"
                  )}
                >
                  /month
                </span>
              </p>
              <p
                className={cn(
                  "text-xs mt-1",
                  plan.highlighted ? "text-primary-200" : "text-gray-400"
                )}
              >
                {plan.note}
              </p>

              <ul className="mt-8 space-y-3">
                {withoutTutorCopy(plan.features, aiTutorEnabled, ([label]) => label).map(([label, included]) => (
                  <li key={label} className="flex items-start gap-3 text-sm">
                    {included ? (
                      <Check className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
                    ) : (
                      <Minus className="w-4 h-4 text-gray-300 shrink-0 mt-0.5" />
                    )}
                    <span
                      className={cn(
                        included
                          ? plan.highlighted
                            ? "text-primary-100"
                            : "text-gray-600"
                          : "text-gray-400 line-through"
                      )}
                    >
                      {label}
                    </span>
                  </li>
                ))}
              </ul>

              <CtaButton
                href={appUrl("/pricing")}
                external
                variant={plan.highlighted ? "secondary" : "ghost"}
                className="w-full mt-8"
              >
                {plan.cta}
              </CtaButton>
            </div>
          ))}
        </div>
      </Section>

      <Section tone="tint" id="live-lessons">
        <SectionHeading
          eyebrow="Live lessons"
          title="What does a tutor cost?"
          subtitle="Live lessons come from a lesson plan, not a rate each tutor sets. Every tutor is in a tier, and your plan decides which tiers you can book. New to live lessons? Start with a one-off starter pack before choosing a plan."
        />
        <div className="text-center">
          <CtaButton href="/tutors">See our tutors</CtaButton>
        </div>
      </Section>
    </>
  );
}
