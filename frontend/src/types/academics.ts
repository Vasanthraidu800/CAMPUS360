export type TimetableStatus = "scheduled" | "changed" | "cancelled";
export type NoticePriority = "normal" | "emergency";

export interface TimetableEntry {
  id: string;
  section: string;
  course_id: string;
  course_code: string;
  course_name: string;
  faculty_id: string;
  faculty_name: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
  room_node_id: string;
  status: TimetableStatus;
}

export interface SubjectAttendance {
  course_id: string;
  course_code: string;
  course_name: string;
  attended: number;
  total: number;
  percent: number;
  classes_needed_to_75: number;
  safe_to_skip: number;
}

export interface AttendanceMeResponse {
  overall_percent: number;
  subjects: SubjectAttendance[];
  low_attendance_alert: boolean;
  alerts: string[];
}

export interface NoticeItem {
  id: string;
  title: string;
  body: string;
  category: string;
  priority: NoticePriority;
  author_id: string;
  author_role: string;
  target: string;
  created_at: string;
  is_read: boolean;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  related_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AssignmentItem {
  id: string;
  course_id: string;
  course_code: string;
  course_name: string;
  faculty_id: string;
  title: string;
  description: string;
  deadline: string;
  created_at: string;
}

export interface SectionStudentAttendance {
  student_id: string;
  name: string;
  email: string;
  overall_percent: number;
}

export interface AttendanceMarkResponse {
  course_id: string;
  date: string;
  inserted: number;
  updated: number;
  newly_below_75_notified: number;
}

export interface NoticeReceipts {
  notice_id: string;
  total_targeted: number;
  read_count: number;
  percent_read: number;
}
