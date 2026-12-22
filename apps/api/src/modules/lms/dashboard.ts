import { sql } from "drizzle-orm";
import {
  type DashboardSource,
  site,
  today,
} from "../../platform/db/dashboard.js";
export const trainingDashboard: DashboardSource = (code, ctx) => {
  if (code !== "formacion") return [];
  const members = sql`select distinct u.id,u.full_name from core.users u join core.memberships m on m.user_id=u.id where u.status='activo' and m.organization_id=core.current_org() and m.status='activa' and (m.valid_until is null or m.valid_until>now()) and ${site(sql`m.recinto_id`, ctx)}`;
  const company = ctx.permissions.has("lms.competency.validate");
  const metrics: import("../../platform/db/dashboard.js").Metric[] = [];
  if (company)
    metrics.push(
      {
        label: "Brechas por puesto",
        section: "blocked",
        query: sql`select a.id,concat_ws(' · ',u.full_name,n.competency_code) title,p.name bucket from lms.position_assignments a join (${members}) u on u.id=a.user_id join lms.job_positions p on p.id=a.position_id join lms.position_competencies n on n.position_id=a.position_id where a.organization_id=core.current_org() and a.since<=${today} and not exists(select from lms.competency_records r where r.organization_id=core.current_org() and r.user_id=a.user_id and r.competency_code=n.competency_code and r.status='vigente' and r.valid_from<=${today} and (r.valid_until is null or r.valid_until>=${today}))`,
      },
      {
        label: "Competencias por vencer",
        section: "due",
        query: sql`select r.id,concat_ws(' · ',u.full_name,r.competency_code,r.valid_until) title,case when r.valid_until=${today} then 'Hoy' else 'Próximos 30 días' end bucket from lms.competency_records r join (${members}) u on u.id=r.user_id where r.organization_id=core.current_org() and r.status='vigente' and r.valid_from<=${today} and r.valid_until between ${today} and ${today}+30`,
      },
    );
  if (company)
    metrics.push({
      label: "Cursos aprobados por miembros",
      query: sql`select e.id,concat_ws(' · ',u.full_name,e.completed_at::date) title from lms.enrollments e join (${members}) u on u.id=e.user_id where e.counterparty_org_id=core.current_org() and e.status='completada'`,
    });
  if (ctx.permissions.has("lms.course.publish"))
    metrics.push({
      label: "Aprobados de la academia",
      query: sql`select e.id,concat_ws(' · ',c.title,e.completed_at::date) title from lms.enrollments e join lms.course_versions v on v.id=e.course_version_id join lms.courses c on c.id=v.course_id where e.organization_id=core.current_org() and e.status='completada'`,
    });
  return metrics;
};
