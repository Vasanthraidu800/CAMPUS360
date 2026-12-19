import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "./components/ProtectedRoute";
import { ToastProvider } from "./components/ui";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { NotificationProvider } from "./context/NotificationContext";
import { AdminAuditPage } from "./pages/AdminAuditPage";
import { AssignmentsPage } from "./pages/AssignmentsPage";
import { AssistantPage } from "./pages/AssistantPage";
import { AttendancePage } from "./pages/AttendancePage";
import { FacultyCertificatesPage } from "./pages/FacultyCertificatesPage";
import { FacultyDashboardPage } from "./pages/FacultyDashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { ManagementDashboardPage } from "./pages/ManagementDashboardPage";
import { ManagementImportPage } from "./pages/ManagementImportPage";
import { ManagementNoticesPage } from "./pages/ManagementNoticesPage";
import { NavigationPage } from "./pages/NavigationPage";
import { NotesPage } from "./pages/NotesPage";
import { NoticesPage } from "./pages/NoticesPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { ServicesPage } from "./pages/ServicesPage";
import { StudentCertificatesPage } from "./pages/StudentCertificatesPage";
import { StudentDashboardPage } from "./pages/StudentDashboardPage";
import { StudyMaterialsPage } from "./pages/StudyMaterialsPage";
import { TimetablePage } from "./pages/TimetablePage";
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
        <NotificationProvider>
          <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/visitor/navigation" element={<NavigationPage visitorMode />} />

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
              path="/student/assignments"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <AssignmentsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/materials"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <StudyMaterialsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/notes"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <NotesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/notifications"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <NotificationsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/certificates"
              element={
                <ProtectedRoute allowedRoles={["student"]}>
                  <StudentCertificatesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/faculty"
              element={
                <ProtectedRoute allowedRoles={["faculty"]}>
                  <FacultyDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/faculty/certificates"
              element={
                <ProtectedRoute allowedRoles={["faculty", "management", "admin"]}>
                  <FacultyCertificatesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/management"
              element={
                <ProtectedRoute allowedRoles={["management", "admin"]}>
                  <ManagementDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/management/notices"
              element={
                <ProtectedRoute allowedRoles={["management", "admin"]}>
                  <ManagementNoticesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/management/import"
              element={
                <ProtectedRoute allowedRoles={["management", "admin"]}>
                  <ManagementImportPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/audit"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <AdminAuditPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<RootRedirect />} />
          </Routes>
          </BrowserRouter>
        </NotificationProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
