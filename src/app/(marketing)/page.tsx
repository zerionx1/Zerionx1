import {PublishedBlocks} from "@/components/marketing/published-blocks";
import {MarketingFooter} from "@/components/marketing/footer";
import {MarketingHeader} from "@/components/marketing/header";
import {ZerionProMaxHome} from "@/components/marketing/zerion-pro-max-home";
export default function HomePage(){return <div id="zerion-public-site" className="zx-site zx-lux-site"><MarketingHeader/><main className="zx-site-main"><ZerionProMaxHome/><PublishedBlocks slug="home"/></main><MarketingFooter/></div>}
