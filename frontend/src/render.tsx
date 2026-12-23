import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import { Landing, Pricing, SystemStatus, Terms } from "./Public";
export { pages, origin } from "./pages";

export function render(path: string) {
  const routes = {
    "/": <Landing />,
    "/pricing": <Pricing plans={[]} user={null} />,
    "/status": <SystemStatus />,
    "/terms": <Terms />,
  };
  return renderToStaticMarkup(
    <StaticRouter location={path}>{routes[path as keyof typeof routes]}</StaticRouter>
  );
}
