import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "./components/ProtectedRoute";
import { ToastProvider } from "./components/ui";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AssistantPage } from "./pages/AssistantPage";
import { AttendancePage } from "./pages/AttendancePage";
import { LoginPage } from "./pages/LoginPage";
import { NavigationPage } from "./pages/NavigationPage";
import { NoticesPage } from "./pages/NoticesPage";
import { ServicesPage } from "./pages/ServicesPage";
import { StudentDashboardPage } from "./pages/StudentDashboardPage";
import { TimetablePage } from "./pages/TimetablePage";
import { WorkspacePlaceholderPage } from "./pages/WorkspacePlaceholderPage";
import { getRoleLandingPath } from "./types/auth";

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getRoleLandingPath(user.role)} replace />;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/student"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <StudentDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/assistant"
              element={
                <ProtectedRoute>
                  <AssistantPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/services"
              element={
                <ProtectedRoute>
                  <ServicesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/navigation"
              element={
                <ProtectedRoute>
                  <NavigationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/attendance"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <AttendancePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/timetable"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <TimetablePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/notices"
              element={
                <ProtectedRoute>
                  <NoticesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/faculty"
              element={
                <ProtectedRoute allowedRoles={["faculty"]}>
                  <WorkspacePlaceholderPage sectionKey="faculty" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/management"
              element={
                <ProtectedRoute allowedRoles={["management", "admin"]}>
                  <WorkspacePlaceholderPage sectionKey="management" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/management/notices"
              element={
                <ProtectedRoute allowedRoles={["management", "admin"]}>
                  <WorkspacePlaceholderPage sectionKey="managementNotices" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/audit"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <WorkspacePlaceholderPage sectionKey="audit" />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<RootRedirect />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
