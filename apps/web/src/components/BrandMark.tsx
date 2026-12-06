import { Link } from "react-router-dom";
import { BRAND, brandingDisclaimer } from "../branding";

export function BrandMark({
  surface = "navy",
  href,
  showName = true,
  stacked = false,
  label = BRAND.name,
  subtitle,
}: {
  surface?: "navy" | "light";
  href?: string;
  showName?: boolean;
  stacked?: boolean;
  label?: string;
  subtitle?: string;
}) {
  const mark = surface === "navy" ? (
    <span className={`flex min-w-0 ${stacked ? "flex-col items-start gap-1" : "items-center gap-2"}`}>
      <img src={BRAND.logo} alt="" className={`w-auto object-contain object-left ${stacked ? "h-9 max-w-full" : "h-8 max-w-[9.5rem]"}`} />
      {showName ? <span className="truncate text-sm font-semibold text-white">{label}</span> : null}
    </span>
  ) : (
    <span className="flex min-w-0 items-center gap-2">
      <img src={BRAND.emblem} alt="" className="h-10 w-10 object-contain" />
      <span className="min-w-0">
        {showName ? <span className="block truncate text-sm font-semibold leading-4 text-ink">{label}</span> : null}
        {subtitle ? <span className="hidden truncate text-[11px] leading-4 text-muted sm:block">{subtitle}</span> : null}
      </span>
    </span>
  );
  if (!href) return mark;
  return <Link to={href} className="min-w-0" aria-label={label}>{mark}</Link>;
}

export function BrandFooter() {
  return (
    <footer className="border-t border-line bg-white px-5 py-3 sm:px-8 lg:px-10">
      <div className="flex w-full items-start gap-3">
        <img src={BRAND.emblem} alt="" className="mt-0.5 h-8 w-8 object-contain" />
        <div className="text-xs leading-5 text-muted">
          <p className="font-semibold text-ink">{BRAND.name}</p>
          <p>{BRAND.description}</p>
          <p>{brandingDisclaimer()}</p>
          <a className="text-blue" href={BRAND.publicSite}>Nigeria Police Force public website</a>
        </div>
      </div>
    </footer>
  );
}
