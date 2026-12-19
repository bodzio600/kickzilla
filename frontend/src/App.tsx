import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, Plan, User } from "./api";
import { Auth, Landing, Pricing, SystemStatus, Terms } from "./Public";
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
        <Route
          path="/login"
          element={
            user ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <Auth key="login" mode="login" onLogin={setUser} />
            )
          }
        />
        <Route
          path="/register"
          element={
            user ? (
              <Navigate
                to={
                  (location.search.includes("plan=")
                    ? "/dashboard/billing"
                    : "/dashboard") + location.search
                }
                replace
              />
            ) : (
              <Auth key="register" mode="register" onLogin={setUser} />
            )
          }
        />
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
              <Navigate to="/login" replace />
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
