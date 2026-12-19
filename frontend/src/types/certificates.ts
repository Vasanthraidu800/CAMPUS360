export type CertificateClassification =
  | "VERIFIED"
  | "SUSPECTED_FRAUD"
  | "MANUAL_REVIEW"
  | "PENDING"
  | "LIKELY_VALID"
  | "SUSPICIOUS"
  | "UNVERIFIABLE";

export type CertificateAIStatus = "pending" | "processing" | "completed" | "failed";

export type FacultyReviewStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "info_requested"
  | "manual_verification";

export interface CertificateIssuer {
  id: string;
  name: string;
  short_name: string;
  official_website: string;
  verification_portal_url: string | null;
  trusted_domains: string[];
  verification_methods: string[];
  supports_public_verification: boolean;
  is_synthetic_demo: boolean;
  notes: string;
}

export interface DecodedQRItem {
  raw_content: string;
  content_type: "url" | "certificate_id" | "text" | string;
  source: string;
  page_number: number | null;
  domain: string | null;
  is_https: boolean;
}

export interface FieldComparisonRow {
  field: string;
  label: string;
  submitted: string | null;
  official: string | null;
  match: boolean | null;
  status: "match" | "mismatch" | "missing_on_certificate" | "not_available" | string;
  note: string;
}

export interface RiskIndicator {
  code: string;
  severity: "low" | "medium" | "high" | string;
  title: string;
  detail: string;
}

export interface VerificationEvidence {
  id: string;
  source_name: string;
  source_url: string | null;
  source_type: string;
  is_official: boolean;
  is_simulated: boolean;
  match_status: "match" | "mismatch" | "partial" | "unavailable" | "restricted" | string;
  comparison_json: Record<string, unknown>;
  snippet: string;
  retrieved_at: string;
}

export interface CertificateVerification {
  id: string;
  certificate_id: string;
  batch_job_id: string | null;
  verification_mode: string;
  is_simulated: boolean;
  status: string;
  classification: CertificateClassification;
  extracted_json: Record<string, unknown>;
  decoded_qr_json: DecodedQRItem[];
  qr_url: string | null;
  issuer_identification_json: {
    matched?: boolean;
    match_method?: string;
    issuer_id?: string | null;
    issuer_name?: string;
    official_website?: string | null;
    verification_portal_url?: string | null;
    trusted_domains?: string[];
    verification_methods?: string[];
    is_synthetic_demo?: boolean;
  };
  issuer_data_json: Record<string, string | null | undefined>;
  field_comparison_json: FieldComparisonRow[];
  mismatches_json: string[];
  status_banner: string;
  sources_searched_json: Array<{
    name: string;
    url?: string;
    status?: string;
    retrieved_at?: string;
    is_simulated?: boolean;
  }>;
  official_matches_json: Array<Record<string, unknown>>;
  supporting_evidence_json: string[];
  inconsistencies_json: string[];
  risk_indicators_json: RiskIndicator[];
  verified_facts_json: string[];
  ai_interpretation: string;
  explanation: string;
  recommended_action: string;
  error_message: string | null;
  analyzed_at: string;
  evidence: VerificationEvidence[];
}

export interface FacultyDecision {
  id: string;
  faculty_id: string;
  faculty_name: string;
  decision: FacultyReviewStatus;
  comment: string;
  ai_classification_at_decision: string | null;
  created_at: string;
}

export interface CertificateAuditLog {
  id: string;
  certificate_id: string | null;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  detail: string;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface StudentCertificate {
  id: string;
  student_id: string;
  student_name: string;
  student_roll_number: string | null;
  title: string;
  certificate_number: string | null;
  issuing_organization: string | null;
  issuer_id: string | null;
  course_name: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  verification_url: string | null;
  qr_verification_url: string | null;
  resubmitted_from_id: string | null;
  attempt_number: number;
  original_filename: string;
  content_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  ai_status: CertificateAIStatus;
  ai_classification: CertificateClassification | null;
  faculty_status: FacultyReviewStatus;
  faculty_feedback: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  is_demo_seed: boolean;
  demo_scenario: string | null;
  created_at: string;
  updated_at: string;
  risk_count: number;
  risk_high_count: number;
  mismatch_count: number;
  mismatches_preview: string[];
  status_banner: string;
  is_simulated: boolean;
  preview_url: string;
}

export interface CertificateDetail extends StudentCertificate {
  issuer: CertificateIssuer | null;
  latest_verification: CertificateVerification | null;
  verification_history: CertificateVerification[];
  decisions: FacultyDecision[];
  audit_logs: CertificateAuditLog[];
}

export interface StudentCertificateStats {
  verification_mode: string;
  is_demo_mode: boolean;
  total: number;
  pending_ai: number;
  ai_completed: number;
  approved: number;
  rejected: number;
  info_requested: number;
}

export interface StudentCertificatesListResponse {
  stats: StudentCertificateStats;
  items: StudentCertificate[];
}

export interface FacultyCertificateStats {
  verification_mode: string;
  is_demo_mode: boolean;
  total_submitted: number;
  ai_completed: number;
  ai_pending: number;
  ai_failed: number;
  verified: number;
  officially_verified: number;
  suspected_fraud: number;
  manual_review_required: number;
  pending_verification: number;
  likely_valid: number;
  manual_review: number;
  suspicious: number;
  unverifiable: number;
  pending_faculty_review: number;
  approved: number;
  rejected: number;
  info_requested: number;
}

export interface BatchJob {
  id: string;
  verification_mode: string;
  status: "queued" | "running" | "completed" | "partial_failure" | "failed" | string;
  total_count: number;
  processed_count: number;
  success_count: number;
  failure_count: number;
  certificate_ids_json: string[];
  results_json: Array<{
    certificate_id: string;
    title?: string;
    status: "completed" | "failed" | string;
    classification?: string | null;
    verification_id?: string;
    error?: string;
  }>;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface CertificateUploadResponse {
  uploaded_count: number;
  error_count: number;
  items: Array<{
    filename: string;
    status: "uploaded" | "duplicate" | "error";
    certificate: StudentCertificate | null;
    detail: string | null;
  }>;
}
