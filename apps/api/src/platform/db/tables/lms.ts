import {
  jsonb,
  pgSchema,
  uuid,
  text,
  integer,
  numeric,
  boolean,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
const lms = pgSchema("lms");
const base = () => ({
  id: uuid("id"),
  organization_id: uuid("organization_id"),
  created_by: uuid("created_by"),
  created_at: timestamp("created_at", { withTimezone: true }),
  updated_at: timestamp("updated_at", { withTimezone: true }),
  row_version: integer("row_version"),
});
export const certificates = lms.table("training_certificates", {
  ...base(),
  enrollment_id: uuid("enrollment_id"),
  code: text("code"),
  verification_code: text("verification_code"),
  holder: text("holder"),
  course: text("course"),
  issued_on: date("issued_on"),
  valid_until: date("valid_until"),
  status: text("status"),
  revoked_reason: text("revoked_reason"),
  revoked_by: uuid("revoked_by"),
  revoked_at: timestamp("revoked_at", { withTimezone: true }),
  document_id: uuid("document_id"),
  pdf_version_id: uuid("pdf_version_id"),
});
export const records = lms.table("competency_records", {
  ...base(),
  counterparty_org_id: uuid("counterparty_org_id"),
  user_id: uuid("user_id"),
  competency_code: text("competency_code"),
  certificate_id: uuid("certificate_id"),
  valid_from: date("valid_from"),
  valid_until: date("valid_until"),
  validated_by: uuid("validated_by"),
  status: text("status"),
  revoked_reason: text("revoked_reason"),
});
export const questions = lms.table("questions", {
  ...base(),
  course_version_id: uuid("course_version_id"),
  previous_id: uuid("previous_id"),
  version_no: integer("version_no"),
  position: integer("position"),
  kind: text("kind"),
  prompt: text("prompt"),
  options: jsonb("options"),
  answer_key: jsonb("answer_key"),
  topic: text("topic"),
  level: integer("level"),
  active: boolean("active"),
});
export const attempts = lms.table("attempts", {
  ...base(),
  course_version_id: uuid("course_version_id"),
  assessment_id: uuid("assessment_id"),
  enrollment_id: uuid("enrollment_id"),
  attempt_no: integer("attempt_no"),
  snapshot: jsonb("snapshot"),
  answers: jsonb("answers"),
  marks: jsonb("marks"),
  score: numeric("score"),
  passed: boolean("passed"),
  status: text("status"),
  started_at: timestamp("started_at", { withTimezone: true }),
  deadline: timestamp("deadline", { withTimezone: true }),
  submitted_at: timestamp("submitted_at", { withTimezone: true }),
  graded_by: uuid("graded_by"),
  evidence_version_id: uuid("evidence_version_id"),
  feedback: text("feedback"),
});
export const courses = lms.table("courses", {
  ...base(),
  is_public: boolean("is_public"),
  code: text("code"),
  slug: text("slug"),
  title: text("title"),
  category: text("category"),
  modality: text("modality"),
});
export const course_versions = lms.table("course_versions", {
  ...base(),
  is_public: boolean("is_public"),
  course_id: uuid("course_id"),
  version_no: integer("version_no"),
  program: jsonb("program"),
  validity_months: integer("validity_months"),
  competencies: jsonb("competencies"),
  max_attempts: integer("max_attempts"),
  time_limit_minutes: integer("time_limit_minutes"),
  objectives: text("objectives"),
  requirements: text("requirements"),
  hours: numeric("hours"),
  pass_score: numeric("pass_score"),
  requires_practical: boolean("requires_practical"),
  authored_by: uuid("authored_by"),
  approved_by: uuid("approved_by"),
  instructor: text("instructor"),
  status: text("status"),
});
export const lessons = lms.table("lessons", {
  ...base(),
  counterparty_org_id: uuid("counterparty_org_id"),
  course_version_id: uuid("course_version_id"),
  position: integer("position"),
  title: text("title"),
  kind: text("kind"),
  body: text("body"),
  minutes: integer("minutes"),
  rights_note: text("rights_note"),
});
export const assessments = lms.table("assessments", {
  ...base(),
  counterparty_org_id: uuid("counterparty_org_id"),
  course_version_id: uuid("course_version_id"),
  kind: text("kind"),
  title: text("title"),
  rubric: text("rubric"),
});
export const cohorts = lms.table("cohorts", {
  listing_id: uuid("listing_id"),
  ...base(),
  is_public: boolean("is_public"),
  course_version_id: uuid("course_version_id"),
  code: text("code"),
  starts_on: date("starts_on"),
  ends_on: date("ends_on"),
  capacity: integer("capacity"),
  enrolled: integer("enrolled"),
});
export const enrollments = lms.table("enrollments", {
  seller_order_id: uuid("seller_order_id"),
  ...base(),
  counterparty_org_id: uuid("counterparty_org_id"),
  course_version_id: uuid("course_version_id"),
  cohort_id: uuid("cohort_id"),
  user_id: uuid("user_id"),
  status: text("status"),
  completed_at: timestamp("completed_at", { withTimezone: true }),
  agreement: text("agreement"),
});
export const learningProgress = lms.table("learning_progress", {
  ...base(),
  counterparty_org_id: uuid("counterparty_org_id"),
  course_version_id: uuid("course_version_id"),
  enrollment_id: uuid("enrollment_id"),
  lesson_id: uuid("lesson_id"),
  seconds: integer("seconds"),
  completed_at: timestamp("completed_at", { withTimezone: true }),
});
export const learning_routes = lms.table("learning_routes", {
  ...base(),
  is_public: boolean("is_public"),
  code: text("code"),
  title: text("title"),
});
export const route_courses = lms.table("route_courses", {
  ...base(),
  is_public: boolean("is_public"),
  route_id: uuid("route_id"),
  course_id: uuid("course_id"),
  position: integer("position"),
});

export const positions = lms.table("job_positions", {
  ...base(),
  code: text("code"),
  name: text("name"),
});
export const needs = lms.table("position_competencies", {
  ...base(),
  position_id: uuid("position_id"),
  competency_code: text("competency_code"),
});
export const assignments = lms.table("position_assignments", {
  ...base(),
  position_id: uuid("position_id"),
  user_id: uuid("user_id"),
  since: date("since"),
});
export const requirements = lms.table("task_requirements", {
  ...base(),
  permission_code: text("permission_code"),
  competency_code: text("competency_code"),
  enforced_from: date("enforced_from"),
});
