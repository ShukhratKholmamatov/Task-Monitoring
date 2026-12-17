import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Loading } from "./components/ui";
import AppShell from "./layout/AppShell";
import { RequireAuth, useAuth } from "./lib/auth";
import { AcceptInvitePage, LoginPage, ResetPasswordPage } from "./pages/auth";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const MyWork = lazy(() => import("./pages/MyWork"));
const Tasks = lazy(() => import("./pages/Tasks"));
const TaskDetail = lazy(() => import("./pages/TaskDetail"));
const WeeklyPlan = lazy(() => import("./pages/WeeklyPlan"));
const Approvals = lazy(() => import("./pages/Approvals"));
const Documents = lazy(() => import("./pages/Documents"));
const DocumentDetail = lazy(() => import("./pages/DocumentDetail"));
const Calendar = lazy(() => import("./pages/Calendar"));
const Team = lazy(() => import("./pages/Team"));
const TeamMember = lazy(() => import("./pages/TeamMember"));
const Reports = lazy(() => import("./pages/Reports"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Notifications = lazy(() => import("./pages/Notifications"));
const ArchivePage = lazy(() => import("./pages/Archive"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const Audit = lazy(() => import("./pages/Audit"));
const NotFound = lazy(() => import("./pages/NotFound"));

function DirectorOnly({ children }: { children: ReactNode }) {
  const { isDirector } = useAuth();
  return isDirector ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

const page = (el: ReactNode) => <Suspense fallback={<Loading rows={6} />}>{el}</Suspense>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/accept-invitation" element={<AcceptInvitePage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={page(<Dashboard />)} />
        <Route path="/my-work" element={page(<MyWork />)} />
        <Route path="/tasks" element={page(<Tasks />)} />
        <Route path="/tasks/:code" element={page(<TaskDetail />)} />
        <Route path="/weekly-plan" element={page(<WeeklyPlan />)} />
        <Route path="/approvals" element={page(<Approvals />)} />
        <Route path="/documents" element={page(<Documents />)} />
        <Route path="/documents/:code" element={page(<DocumentDetail />)} />
        <Route path="/calendar" element={page(<Calendar />)} />
        <Route path="/team" element={page(<Team />)} />
        <Route path="/team/:id" element={page(<TeamMember />)} />
        <Route path="/reports" element={page(<Reports />)} />
        <Route path="/analytics" element={page(<DirectorOnly><Analytics /></DirectorOnly>)} />
        <Route path="/notifications" element={page(<Notifications />)} />
        <Route path="/archive" element={page(<ArchivePage />)} />
        <Route path="/settings" element={page(<SettingsPage />)} />
        <Route path="/audit" element={page(<DirectorOnly><Audit /></DirectorOnly>)} />
        <Route path="*" element={page(<NotFound />)} />
      </Route>
    </Routes>
  );
}
