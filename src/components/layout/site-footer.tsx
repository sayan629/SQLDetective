import { BrandMark } from "@/components/ui/brand-mark";
import { site } from "@/config/site";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <span className="footer-brand">
          <BrandMark /> {site.name}
        </span>
        <span>{site.tagline}</span>
      </div>
    </footer>
  );
}
