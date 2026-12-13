import { MarketingFooter } from "@/components/marketing/footer";
import { MarketingHeader } from "@/components/marketing/header";
import { ZerionProMaxHome } from "@/components/marketing/zerion-pro-max-home";

export default function HomePage() {
  return (
    <div className="zx-site">
      <MarketingHeader />
      <main className="zx-site-main"><ZerionProMaxHome /></main>
      <MarketingFooter />
    </div>
  );
}
