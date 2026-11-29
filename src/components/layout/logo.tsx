import Link from "next/link";
import { cn } from "@/lib/utils";
import { LeonLogo } from "@/components/brand/leon-logo";

interface LogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  showText?: boolean;
}

export function Logo({ className, size = "md", showText = true }: LogoProps) {
  return (
    <Link href="/" className={cn("flex items-center group", className)}>
      <LeonLogo size={size} showText={showText} className="group-hover:scale-[1.02] transition-transform" />
    </Link>
  );
}
