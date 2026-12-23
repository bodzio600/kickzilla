import { origin, pages } from "./pages";
import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, Plan, User } from "./api";
import { Auth, destination, ForgotPassword, ResetPassword, VerifyEmail } from "./Auth";
import { Landing, Pricing, SystemStatus, Terms } from "./Public";
import { Dashboard } from "./Dashboard";
export function App() {
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [plans, setPlans] = useState<Plan[]>([]),
    [catalogError, setCatalogError] = useState("");
  const location = useLocation();
  useEffect(() => {
    api<User>("/auth/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setReady(true));
    api<{ plans: Plan[] }>("/plans")
      .then((d) => setPlans(d.plans))
      .catch((e) => setCatalogError(e.message));
  }, []);
  useEffect(() => {
    const path = location.pathname;
    const page = Object.hasOwn(pages, path) ? pages[path] : null;
    document.title = page?.[0] ?? "kickZILLA";
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (description) description.content = page?.[1] ?? "";
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (page) {
      canonical ??= document.createElement("link");
      canonical.rel = "canonical";
      canonical.href = origin + path;
      document.head.appendChild(canonical);
    } else {
      canonical?.remove();
    }
    window.scrollTo(0, 0);
    if (location.hash) {
      requestAnimationFrame(() =>
        document.getElementById(location.hash.slice(1))?.scrollIntoView(),
      );
    }
  }, [location.pathname, location.hash]);
  return (
    <>
      {catalogError && (
        <div className="global-error" role="alert">
          Catalogue unavailable: {catalogError}. Please check the API and
          refresh.
        </div>
      )}
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route
          path="/pricing"
          element={<Pricing plans={plans} user={user} />}
        />
        <Route path="/status" element={<SystemStatus />} />
        <Route path="/terms" element={<Terms />} />
        {(["login", "register"] as const).map((mode) => (
          <Route
            key={mode}
            path={"/" + mode}
            element={
              user ? (
                <Navigate to={destination(location)} replace />
              ) : (
                <Auth key={mode} mode={mode} onLogin={setUser} />
              )
            }
          />
        ))}
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/verify" element={<VerifyEmail onLogin={setUser} />} />
        <Route path="/reset-password" element={<ResetPassword onLogin={setUser} />} />
        <Route
          path="/dashboard/*"
          element={
            !ready ? (
              <div className="loading">Opening your control room…</div>
            ) : user ? (
              <Dashboard
                user={user}
                plans={plans}
                onLogout={() => setUser(null)}
                onUser={setUser}
              />
            ) : (
              <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
            )
          }
        />
        <Route
          path="*"
          element={
            <div className="not-found">
              <h1>This part of the city is quiet.</h1>
              <a href="/">Back to kickZILLA →</a>
            </div>
          }
        />
      </Routes>
    </>
  );
}
