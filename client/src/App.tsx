import { FreePlanContext } from "@/lib/plan-context";
import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fetchExportEntitlement } from "@/lib/export-access";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import { OfflineBanner } from "@/components/NetworkStatusIndicator";
import { PWAInstallPrompt } from "@/components/PWAInstallPrompt";
import { BetaAccessGate } from "@/components/BetaAccessGate";
import AccountAccess from "@/components/AccountAccess";
import { FlockLanding } from "@/components/FlockLanding";
import { isInstalledBreedLogRuntime } from "@/lib/runtime-updates";
import { TrialWelcome } from "@/components/TrialWelcome";
import { completeAccountSignIn, accountRequest } from "@/lib/account-session";
import { ThemeProvider } from "@/components/ThemeProvider";
import { AppUpdateBanner } from "@/components/AppUpdateBanner";
import { NavigationHistoryProvider } from "@/lib/navigation-history-context";
import { AIAssistantProvider } from "@/lib/ai-assistant-context";
import { AskBreedLogButton } from "@/components/AskBreedLogButton";
import { BreedLogAssistantPanel } from "@/components/BreedLogAssistantPanel";
import { useState, useEffect, lazy, Suspense, Component, type ReactNode } from "react";
import { normalizePreviewPath } from "@/lib/route-normalization";
import { initTelemetry, trackRouteView, destroyTelemetry } from "@/lib/telemetry";

import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/Dashboard";

// Lazy load less frequently used pages for faster initial load
const Animals = lazy(() => import("@/pages/Animals"));
const AnimalDetail = lazy(() => import("@/pages/AnimalDetail"));
const Breeding = lazy(() => import("@/pages/Breeding"));
const MatingGroupDetail = lazy(() => import("@/pages/MatingGroupDetail"));
const BreedingEventDetail = lazy(() => import("@/pages/BreedingEventDetail"));
const Health = lazy(() => import("@/pages/Health"));
const HealthEventDetail = lazy(() => import("@/pages/HealthEventDetail"));
const Settings = lazy(() => import("@/pages/Settings"));
const Lambs = lazy(() => import("@/pages/Lambs"));
const Analysis = lazy(() => import("@/pages/Analysis"));
const Records = lazy(() => import("@/pages/Records"));
const Admin = lazy(() => import("@/pages/Admin"));
const Help = lazy(() => import("@/pages/Help"));
const ReportIssue = lazy(() => import("@/pages/ReportIssue"));
const Genetics = lazy(() => import("@/pages/Genetics"));
const LegalDocumentPage = lazy(() => import("@/pages/LegalDocumentPage"));

// Loading fallback for lazy loaded pages

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}


class RouteErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background px-4">
          <div className="max-w-md text-center space-y-3">
            <h2 className="text-xl font-bold">BreedLog page failed to load</h2>
            <p className="text-muted-foreground text-sm">A route failed to load. Please reload the app to continue.</p>
            <button className="rugged-btn bg-primary text-primary-foreground px-4 py-2 rounded" onClick={() => window.location.reload()}>Reload App</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function Router() {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/animals" component={Animals} />
        <Route path="/animals/:id" component={AnimalDetail} />
        <Route path="/analysis" component={Analysis} />
        <Route path="/data" component={Analysis} />
        <Route path="/lambs" component={Lambs} />
        <Route path="/breeding" component={Breeding} />
        <Route path="/breeding/groups/:id" component={MatingGroupDetail} />
        <Route path="/breeding/events/:id" component={BreedingEventDetail} />
        <Route path="/health" component={Health} />
        <Route path="/health/:id" component={HealthEventDetail} />
        <Route path="/records" component={Records} />
        <Route path="/settings" component={Settings} />
        <Route path="/admin" component={Admin} />
        <Route path="/help" component={Help} />
        <Route path="/report-issue" component={ReportIssue} />
        <Route path="/genetics" component={Genetics} />
        <Route path="/legal/:document" component={LegalDocumentPage} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  </RouteErrorBoundary>
  );
}

function AuthenticatedApp() {
  const { isTrial, account } = useAuth();
  // Trial records the signup channel. Only verified access for this workspace
  // changes export visibility. AI has its own independent availability rules.
  const { data: access } = useQuery({
    queryKey: ["/api/entitlements/me"], queryFn: fetchExportEntitlement,
    enabled: isTrial && !!account, staleTime: 15_000, refetchInterval: 30_000,
  });
  const premium = !!account && access?.workspaceUserId === account.workspaceUserId &&
    access?.entitlement?.planId === "premium";
  return (
    <AIAssistantProvider>
      <NavigationHistoryProvider>
        <OfflineBanner />
        <AppUpdateBanner />
        <PWAInstallPrompt />
        <FreePlanContext.Provider value={isTrial && !premium}>
          <Router />
        </FreePlanContext.Provider>
        {!isTrial && <AskBreedLogButton />}
        {!isTrial && <BreedLogAssistantPanel />}
      </NavigationHistoryProvider>
    </AIAssistantProvider>
  );
}

// Version stored locally to check against server
const LOCAL_VERSION_KEY = "breedlog_app_version";

async function checkAndReloadIfVersionMismatch() {
  if (!navigator.onLine) {
    return false;
  }
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    const response = await fetch("/api/version", { 
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (response.ok) {
      const { version } = await response.json();
      const localVersion = localStorage.getItem(LOCAL_VERSION_KEY);
      
      if (localVersion && localVersion !== version) {
        console.log(`[Version] Mismatch detected: local=${localVersion}, server=${version}. Reloading...`);
        localStorage.setItem(LOCAL_VERSION_KEY, version);
        // Force reload to get fresh assets
        window.location.reload();
        return true;
      }
      
      // Store current version
      localStorage.setItem(LOCAL_VERSION_KEY, version);
    }
  } catch (err) {
    console.log("[Version] Check failed, continuing...", err);
  }
  return false;
}

function AppContent() {
  const { user, account, isTrial, accountError, isLoading: authLoading, deviceId } = useAuth();
  const [location, navigate] = useLocation();
  const [versionChecked, setVersionChecked] = useState(false);
  const [telemetryStarted, setTelemetryStarted] = useState(false);

  useEffect(() => {
    const normalized = normalizePreviewPath(location);
    if (normalized !== location) {
      navigate(normalized, { replace: true });
    }
  }, [location, navigate]);

  // Start telemetry once the user is known (authenticated)
  useEffect(() => {
    if (user && !telemetryStarted) {
      setTelemetryStarted(true);
      try { initTelemetry(); } catch { /* never crash */ }
      return () => { try { destroyTelemetry(); } catch { /* ok */ } };
    }
  }, [user, telemetryStarted]);

  // Track route views after telemetry is started
  useEffect(() => {
    if (!telemetryStarted) return;
    try { trackRouteView(location); } catch { /* never crash */ }
  }, [location, telemetryStarted]);

  // Check version on startup
  useEffect(() => {
    checkAndReloadIfVersionMismatch().then(reloading => {
      if (!reloading) {
        setVersionChecked(true);
      }
    });
  }, []);
  
  if (!versionChecked || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-muted-foreground">Initializing BreedLog...</p>
        </div>
      </div>
    );
  }
  
  // Admin route bypasses beta access gate (protected by PIN instead)
  if (location === "/admin") {
    return (
      <RouteErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <Admin />
        </Suspense>
      </RouteErrorBoundary>
    );
  }

  if (location.startsWith("/legal/")) {
    return (
      <RouteErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          <Router />
        </Suspense>
      </RouteErrorBoundary>
    );
  }
  
  if (account) {
    if (location === "/welcome" && isTrial) return <TrialWelcome />;
    return <AuthenticatedApp />;
  }
  if (accountError && navigator.onLine) {
    return <div className="min-h-screen flex items-center justify-center p-6"><div role="alert">
      <h1 className="text-xl font-bold">Unable to check your account</h1>
      <p>Your records have not been changed. Please reconnect and try again.</p>
      <button className="rugged-btn mt-4 p-3" onClick={() => window.location.reload()}>Try again</button>
      <button className="rugged-btn mt-4 ml-3 p-3" onClick={async () => {
        try {
          await accountRequest("/api/auth/logout", {});
          window.location.assign("/auth/login");
        } catch { window.alert("Reconnect to return to sign in. Your pending records remain on this device."); }
      }}>Sign in to the original workspace</button>
    </div></div>;
  }
  if (location !== "/beta" && !localStorage.getItem("breedlog_beta_access")) {
    if (location === "/" && !isInstalledBreedLogRuntime() && !localStorage.getItem("breedlog_account_session")) {
      return <FlockLanding />;
    }
    const fromLanding = location.startsWith("/auth/") && typeof window.history.state?.landing === "string";
    return <AccountAccess fromLanding={fromLanding} onAuthenticated={completeAccountSignIn} onLegacy={() => navigate("/beta")} />;
  }

  // Legacy beta workspaces retain their original invitation-based entry.
  return (
    <>
      {location === "/beta" && <button className="fixed top-3 left-3 z-50 bg-background border rounded px-3 py-2 text-sm" onClick={() => navigate("/auth/login")}>Farmer account sign in</button>}
      <BetaAccessGate deviceId={deviceId}><AuthenticatedApp /></BetaAccessGate>
    </>
  );
}

function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <AppContent />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
