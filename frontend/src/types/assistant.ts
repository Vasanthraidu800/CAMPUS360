export interface Citation {
  title: string;
  date: string;
  document_id: string;
}

export interface OfficeSummary {
  name: string;
  building: string;
  floor: string;
  contact: string;
}

export interface AskResponse {
  answer: string;
  citations: Citation[];
  confidence: number;
  office: OfficeSummary | null;
  navigate_to: string | null;
  abstained: boolean;
  latency_ms: number;
}

export interface DocumentListItem {
  id: string;
  title: string;
  category: string;
  source: string;
  doc_date: string;
  office_id: string | null;
  status: string;
  created_at: string;
  chunk_count: number;
  indexed: boolean;
}

export interface DocumentDetail extends DocumentListItem {
  file_path: string | null;
  content_text: string;
  created_by: string;
}
