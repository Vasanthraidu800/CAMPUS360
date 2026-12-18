export interface OfficeDetail {
  id: string;
  name: string;
  building: string;
  floor: string;
  room: string;
  timings: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
}

export interface ServiceListItem {
  id: string;
  name: string;
  description: string;
  category: string;
  fee: string;
  processing_time: string;
  office_id: string;
  required_documents?: string[];
  procedure_steps?: string[];
  office?: OfficeDetail | null;
  navigate_to?: string | null;
}

export interface ServiceDetail extends ServiceListItem {
  required_documents: string[];
  procedure_steps: string[];
  office: OfficeDetail;
  navigate_to: string;
}
