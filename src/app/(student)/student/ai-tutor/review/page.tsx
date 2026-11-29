import { redirect } from "next/navigation";

// The review deck moved to /student/review when it started holding lesson
// vocabulary as well as tutor phrases: it is for every student, so it no longer
// lives under the AI tutor (whose layout hides it when the tutor is off).
export default function OldTutorReviewPage() {
  redirect("/student/review");
}
