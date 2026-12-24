import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", start_url: "/install", scope: "/", name: "Zerion X1", short_name: "Zerion X1",
    description: "Charts, strategies and your trading accounts.",
    display: "standalone", background_color:"#F8F6EE", theme_color:"#2E3A2F",
    icons: [192,512].map(size=>({src:"/app-icon/"+size,sizes:size+"x"+size,type:"image/png",purpose:"any"})),
    shortcuts:[{name:"Charts",url:"/install?open=charts"},{name:"Positions",url:"/install?open=positions"}]
  };
}
