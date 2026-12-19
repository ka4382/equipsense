// Client projections of the REST resources documented in docs/api-reference.md.
export type Role = "admin" | "engineer" | "viewer" | "demo";
export type User = { id: number; email: string; username: string; name: string; role: Role; active: boolean };
export type Session = { user: User; csrf: string };
export type Page<T> = { items: T[]; total: number };
export type Filters = { equipment_id?: string; from_date?: string; to_date?: string; status?: string };
export type Settings = { review_threshold: number; alert_threshold: number; threshold: number };
export type Audit = { id: number; created_at: string; username: string; action: string; detail: string };

export type Risk = "Normal" | "Review" | "Elevated" | "Unrated";
export type Equipment = {
  id: string;
  name: string;
  model: string;
  location: string;
  product_type: "L" | "M" | "H";
  commissioned_on: string;
  last_inspection: string | null;
  interval_days: number;
  notes: string;
  status: "active" | "offline" | "archived";
  risk: Risk;
  score: number | null;
  last_reading: string | null;
  next_due: string | null;
};
export type Sensors = {
  air_temp: number;
  process_temp: number;
  rpm: number;
  torque: number;
  tool_wear: number;
};
export type Prediction = Sensors & {
  id: number;
  reading_id: number;
  equipment_id: string;
  product_type: string;
  recorded_at: string;
  source: string;
  score: number;
  risk: Risk;
  failure: boolean;
  model: string;
  version: string;
  threshold: number;
  created_at: string;
  contributors: string[];
};
export type Simulation = {
  state: "running" | "paused" | "stopped";
  equipment_id: string | null;
  scenario: string;
  speed: number;
  count: number;
};
export type Summary = {
  total: number;
  recent: number;
  normal: number;
  review: number;
  elevated: number;
  open_orders: number;
  overdue: number;
  active_alerts: number;
  updated_at: string;
};
export type Alert = {
  id: number;
  equipment_id: string;
  prediction_id: number | null;
  message: string;
  risk: Risk;
  acknowledged: boolean;
  created_at: string;
};

export const priorities = ["Low", "Medium", "High", "Critical"] as const;
export const categories = ["Preventive", "Corrective", "Inspection", "Repair", "Overhaul"] as const;
export const statuses = ["Open", "Scheduled", "In Progress", "Completed", "Cancelled"] as const;
export type OrderStatus = (typeof statuses)[number];
export type WorkOrder = {
  id: number;
  equipment_id: string;
  category: (typeof categories)[number];
  priority: (typeof priorities)[number];
  description: string;
  due_date: string;
  technician: string;
  notes: string;
  prediction_id: number | null;
  suggestion_id: number | null;
  status: OrderStatus;
  created_at: string;
  completed_at: string | null;
  cancel_reason: string | null;
};
export type Detail = WorkOrder & {
  events: { status: OrderStatus; created_at: string; notes: string }[];
};
export type Suggestion = Pick<WorkOrder, "id" | "equipment_id" | "category" | "description" | "created_at" | "prediction_id" | "due_date">;
export type Diagnostic = {
  id: number;
  equipment_id: string;
  created_at: string;
  findings: {
    rule: string;
    condition: string;
    evidence: string;
    factor: string;
    verification: string;
    category: string;
    escalation: string;
  }[];
};

type Evaluation = {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  f2: number;
  average_precision: number;
  roc_auc: number;
  confusion_matrix: [[number, number], [number, number]];
};
export type Benchmark = {
  dataset_size: number;
  split: { train: number; validation: number; test: number };
  model: string;
  version: string;
  threshold: number;
  features: string[];
  validation: (Evaluation & { model: string; features: string; threshold: number; train_seconds: number; inference_ms: number; size_bytes: number })[];
  test: Evaluation;
  latency: { median_ms: number; p95_ms: number; batch_rows_per_second: number; load_ms: number; samples: number };
};
