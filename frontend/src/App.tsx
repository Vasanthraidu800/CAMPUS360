import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "./components/ProtectedRoute";
import { ToastProvider } from "./components/ui";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AssistantPage } from "./pages/AssistantPage";
import { LoginPage } from "./pages/LoginPage";
import { NavigationPage } from "./pages/NavigationPage";
import { ServicesPage } from "./pages/ServicesPage";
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
                  <WorkspacePlaceholderPage sectionKey="student" />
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
                  <WorkspacePlaceholderPage sectionKey="attendance" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/timetable"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <WorkspacePlaceholderPage sectionKey="timetable" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/notices"
              element={
                <ProtectedRoute>
                  <WorkspacePlaceholderPage sectionKey="notices" />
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
