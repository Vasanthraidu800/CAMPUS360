export interface ImportNoticeItem {
  title: string;
  body: string;
  target_role: string | null;
  target_section: string | null;
  priority: string;
}

export interface ImportTimetableItem {
  section: string;
  day_of_week: string;
  period: string;
  subject_code: string;
  faculty_name: string;
  room: string;
}

export interface ImportAttendanceItem {
  student_roll: string;
  subject_code: string;
  classes_held: number;
  classes_attended: number;
}

export interface ImportEventItem {
  title: string;
  description: string;
  date: string;
  venue: string;
}

export interface ImportAssignmentItem {
  title: string;
  subject_code: string;
  due_date: string;
  description: string;
}

export interface ImportServiceItem {
  name: string;
  office_name: string;
  description: string;
  required_documents: string[];
}

export interface StructuredImportData {
  notices: ImportNoticeItem[];
  timetable_entries: ImportTimetableItem[];
  attendance_records: ImportAttendanceItem[];
  events: ImportEventItem[];
  assignments: ImportAssignmentItem[];
  services: ImportServiceItem[];
}

export interface ImportSectionCounts {
  notices: number;
  timetable_entries: number;
  attendance_records: number;
  events: number;
  assignments: number;
  services: number;
}

export interface PdfImportPreviewResponse {
  import_id: string;
  filename: string;
  title: string;
  category: string;
  doc_date: string;
  extracted_text: string;
  data: StructuredImportData;
  counts: ImportSectionCounts;
  warnings: string[];
}

export interface PdfImportConfirmResponse {
  status: string;
  filename: string;
  document_id: string;
  document_title: string;
  chunks_indexed: number;
  written_counts: ImportSectionCounts;
  warnings: string[];
}
