import "../flock-landing.css";
import { cn } from "@/lib/utils";

export function FlockLogo() {
  return <span className="flock-logo" role="img" aria-label="BREEDLOG — Breed Smart, Farm Better" />;
}

interface LogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
  showTagline?: boolean;
}

const sizeMap = {
  sm: "w-40",
  md: "w-52",
  lg: "w-full max-w-[360px]",
};

export function Logo({ size = "lg", className, showTagline = false }: LogoProps) {
  return (
    <div className={cn("flex w-full flex-col items-center", className)}>
      <div data-testid="logo-breedlog" className={cn(sizeMap[size], "max-w-full [&_.flock-logo]:w-full")}><FlockLogo /></div>
      {showTagline && (
        <p
          className="sr-only"
          data-testid="text-tagline"
        >
          Breed Smart, Farm Better
        </p>
      )}
    </div>
  );
}
