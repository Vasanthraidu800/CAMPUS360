export type UserRole = "student" | "faculty" | "management" | "admin";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department?: string | null;
  section?: string | null;
  full_section?: string | null;
  roll_number?: string | null;
  year?: number | null;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: UserProfile;
}

export interface AuditLogItem {
  id: string;
  user_id: string | null;
  action: string;
  detail: string | null;
  created_at: string;
}

export function getRoleLandingPath(role: UserRole): string {
  if (role === "student") return "/student";
  if (role === "faculty") return "/faculty";
  return "/management";
}
