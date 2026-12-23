import { readFileSync, writeFileSync } from "node:fs";
import { origin, pages, render } from "./ssr/render.js";

const template = readFileSync("dist/index.html", "utf8");
const write = (name, body) => writeFileSync("dist/" + name, body);
const paths = Object.keys(pages);
for (const path of paths) {
  const [title, description] = pages[path];
  const head = `<title>${title.replaceAll("&", "&amp;")}</title>
<meta name="description" content="${description}"/>
<link rel="canonical" href="${origin + path}"/>
<script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@type":path === "/" ? "WebSite" : "WebPage",name:path === "/" ? "kickZILLA" : title,url:origin + path,description,inLanguage:"en"})}</script>
<link rel="alternate" type="text/plain" href="/llms.txt" title="kickZILLA site guide"/>`;
  write((path.slice(1) || "home") + ".html", template
    .replace(/<meta name="description"[^>]*>/, "")
    .replace(/<title>.*?<\/title>/, () => head)
    .replace('<div id="root"></div>', () => `<div id="root">${render(path)}</div>`));
}
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(path => `  <url><loc>${origin + path}</loc></url>`).join("\n")}
</urlset>
`);
write("robots.txt", `User-agent: *
Allow: /
Allow: /api/plans$
Allow: /api/status$
Disallow: /api/
Disallow: /dashboard
Disallow: /healthz

Sitemap: ${origin}/sitemap.xml
`);
write("llms.txt", `# kickZILLA

> Viewer connection controls for Kick streams. Connections do not guarantee counted viewers. Artificial engagement may violate platform rules. Chat and follow bots are unavailable.

## Public pages

${paths.map(path => `- [${pages[path][0]}](${origin + path}): ${pages[path][1]}`).join("\n")}

## Public data

- [Current plans](${origin}/api/plans): JSON with USD prices and connection limits.
- [Live service status](${origin}/api/status): JSON with service availability.
- [Sitemap](${origin}/sitemap.xml)
`);
