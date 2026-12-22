import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { Client } from "pg";
import PDFDocument from "pdfkit";
import { createPasswordHash } from "../src/modules/identity/domain/password-policy.js";
import { FileStore } from "../src/platform/files/file-store.js";
import { branches } from "../test/setup/database.js";

export async function seedWorkflowQuote(
  db: Client,
  buyer: string,
  seller: string,
  buyerId: string,
  sellerId: string,
) {
  const { rows } = await db.query<{
    id: string;
    quotation_id: string;
    line_no: number;
  }>(
    `
    with request as (
      insert into market.rfqs(organization_id,code,subject,requirements,respond_by,status,created_by)
      values($1,'RFQ-DEMO-001','Recepción, almacenaje y maniobra','Custodia de pallets y control de salida',now()+interval '7 days','adjudicada',$3)
      returning *
    ), invitation as (
      insert into market.rfq_invitations(rfq_id,organization_id,counterparty_org_id,code,subject,requirements,respond_by,status)
      select id,$2,$1,code,subject,requirements,respond_by,'cerrada' from request returning *
    ), quote as (
      insert into market.quotations(rfq_id,rfq_invitation_id,organization_id,counterparty_org_id,code,version_no,currency,total,valid_until,terms,status,accepted_by,accepted_at,created_by)
      select rfq_id,id,$2,$1,'COT-DEMO-001',1,'USD',390,now()+interval '7 days','Operación de demostración','aceptada',$3,now(),$4 from invitation returning id
    )
    insert into market.quotation_lines(quotation_id,organization_id,counterparty_org_id,line_no,description,charge_basis,quantity,days,unit_price,line_total)
    select id,$2,$1,l.* from quote cross join (values
      (1,'Almacenaje','unidad_dia',100,3,0.80,240),
      (2,'Maniobra','unidad',100,null,1.50,150)
    ) as l(n,description,basis,quantity,days,price,total)
    returning id,quotation_id,line_no
  `,
    [buyer, seller, buyerId, sellerId],
  );
  const first = rows.find((line) => line.line_no === 1)!;
  return {
    id: first.quotation_id,
    storage: first.id,
    handling: rows.find((line) => line.line_no === 2)!.id,
  };
}

export async function completeWorkflowDemo(db: Client, files: string) {
  const {
    rows: [order],
  } = await db.query(
    "select o.id,o.cart_id,o.organization_id buyer,o.confirmed_by,s.id sub,s.organization_id seller from market.orders o join market.seller_orders s on s.order_id=o.id where o.code='ORD-WMS'",
  );
  if (!order) throw new Error("Falta el pedido del escenario de operación.");
  const password = "Agd!" + randomBytes(18).toString("base64url") + "9";
  const digest = await createPasswordHash(password);
  // The isolated demo signs in without a second factor; the project catalog keeps its MFA rules.
  await db.query("update core.roles set requires_mfa=false where requires_mfa");
  await db.query("delete from core.recovery_codes");
  await db.query("delete from core.mfa_factors");
  const { rows: roles } = await db.query(
    "select id,code,name,org_kinds[1] kind,scope,requires_mfa from core.roles where profile_code is not null order by profile_code",
  );
  if (roles.length !== 39)
    throw new Error("El escenario necesita el catálogo de 39 roles.");
  const users = new Map<
    string,
    { id: string; org: string; login: string; mfa: boolean }
  >();
  await db.query("begin");
  try {
    const orgs = new Map<string, string>([
      ["agd", branches[0].org],
      ["cliente", order.buyer],
    ]);
    for (const [kind, login] of [
      ["terminal", "plan.tos"],
      ["transportista", "viajes.tos"],
      ["agente_aduanal", "agente.e4"],
      ["financiera", "acreedor.e5"],
      ["naviera", "naviera.e4"],
      ["operador_logistico", "consolida.e4"],
    ]) {
      const {
        rows: [actor],
      } = await db.query(
        "select m.organization_id from core.memberships m join core.users u on u.id=m.user_id where u.login=$1",
        [login],
      );
      if (!actor) throw new Error("Falta el actor de operación " + login);
      orgs.set(kind, actor.organization_id);
    }
    const {
      rows: [platform],
    } = await db.query(
      "select id from core.organizations where tax_id='J-00000000-0'",
    );
    orgs.set("plataforma", platform.id);
    const {
      rows: [school],
    } = await db.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,'J-79011870-0','academia','verificada') returning id",
      ["Academia de operaciones · Demo"],
    );
    orgs.set("academia", school.id);
    for (const [kind, name] of [
      ["naviera", "Naviera · Demo"],
      ["operador_logistico", "Operador logístico · Demo"],
    ])
      await db.query(
        "update core.organizations set legal_name=$2,trade_name=$2 where id=$1",
        [orgs.get(kind!), name],
      );
    // Disable the integration accounts and issue fresh login credentials for the demo.
    await db.query("delete from core.sessions");
    await db.query(
      "update core.users set status='bloqueado' where login<>'sistema'",
    );
    for (const role of roles) {
      const org = orgs.get(role.kind);
      if (!org) throw new Error("Falta organización para " + role.code);
      const site =
        role.scope === "recinto"
          ? (
              await db.query(
                "select id from core.recintos where organization_id=$1 order by id limit 1",
                [org],
              )
            ).rows[0]?.id
          : null;
      if (role.scope === "recinto" && !site)
        throw new Error("Falta recinto para " + role.code);
      const login = "flujo." + role.code.replaceAll("_", ".");
      const {
        rows: [actor],
      } = await db.query(
        "insert into core.users(login,full_name,password_hash,status) values($1,$2,$3,'activo') returning id",
        [login, "Demo · " + role.name, digest],
      );
      await db.query(
        "insert into core.memberships(user_id,organization_id,recinto_id,role_id) values($1,$2,$3,$4)",
        [actor.id, org, site, role.id],
      );
      users.set(role.code, {
        id: actor.id,
        org,
        login,
        mfa: role.requires_mfa,
      });
    }

    const purchaser = users.get("comprador")!;
    const supplier = users.get("vendedor")!;
    for (const service of [
      {
        slug: "deposito-flujo-demo",
        title: "Recepción y custodia de pallets · Demo",
        executor: "agd",
        category: "almacenaje",
        org: supplier.org,
        site: branches[0].recintos[0],
        status: "publicada",
      },
      {
        slug: "maniobra-flujo-demo",
        title: "Maniobra portuaria · Demo",
        executor: "tos",
        category: "servicios-de-terminal",
        org: orgs.get("terminal"),
        site: (
          await db.query(
            "select recinto_id from tos.terminals order by id limit 1",
          )
        ).rows[0]?.recinto_id,
        status: "publicada",
      },
      {
        slug: "inspeccion-flujo-demo",
        title: "Inspección de mercancía · Demo",
        executor: "agd",
        category: "operaciones-de-almacen",
        org: supplier.org,
        site: branches[0].recintos[0],
        status: "en_moderacion",
      },
    ]) {
      const visible = service.status === "publicada";
      await db.query(
        `
        insert into market.seller_profiles(organization_id,slug,headline,description,coverage,is_public)
        select id,$2,trade_name,'Prestador del escenario de demostración',array['Puerto de demostración'],true
        from core.organizations where id=$1 on conflict(organization_id) do nothing
      `,
        [service.org, "prestador-" + service.slug],
      );
      await db.query(
        `
        with item as (
          insert into market.catalog_items(organization_id,code,name,description,kind,executor,is_public)
          values($1,$2,$3,'Servicio sintético del flujo de prueba.','servicio',$4,$8) returning id
        ), variant as (
          insert into market.catalog_variants(organization_id,catalog_item_id,sku,name,uom_code,is_public)
          select $1,id,$2,$3,'PAL',$8 from item returning id
        ), offering as (
          insert into market.listings(organization_id,catalog_item_id,slug,title,recinto_id,mode,status,is_public,search_text)
          select $1,id,$2,$3,$5,'cotizacion',$6,$8,lower($3) from item returning id
        ) insert into market.listing_categories(organization_id,listing_id,category_id,is_public)
        select $1,offering.id,c.id,$8 from offering cross join market.categories c where c.slug=$7
      `,
        [
          service.org,
          service.slug,
          service.title,
          service.executor,
          service.site,
          service.status,
          service.category,
          visible,
        ],
      );
    }
    const instructor = users.get("instructor")!;
    const academy = users.get("academia")!;
    const student = users.get("alumno")!;
    await db.query(
      `
      with course as (
        insert into lms.courses(organization_id,code,slug,title,category,modality,is_public)
        values($1,'OPS-DEMO','operacion-portuaria-demo','Recepción segura de pallets','Operaciones','virtual',true) returning id
      ), version as (
        insert into lms.course_versions(organization_id,course_id,version_no,objectives,requirements,hours,pass_score,requires_practical,authored_by,approved_by,instructor,status,is_public)
        select $1,id,1,'Identificar diferencias y daños al recibir mercancía','Sin requisitos previos',1,75,false,$2,$3,'Instructor de demostración','publicada',true from course returning id
      ), lesson as (
        insert into lms.lessons(organization_id,course_version_id,position,title,kind,body,minutes,rights_note)
        select $1,id,1,'Conteo y evidencia de recepción','texto','Contrasta el conteo físico con la orden de ingreso y documenta cualquier diferencia antes del cierre.',20,'Contenido de demostración' from version
      ), cohort as (
        insert into lms.cohorts(organization_id,course_version_id,code,starts_on,ends_on,capacity,enrolled,is_public)
        select $1,id,'COH-DEMO',current_date-1,current_date+45,20,1,true from version returning id,course_version_id
      )
      insert into lms.enrollments(organization_id,counterparty_org_id,course_version_id,cohort_id,user_id,status,agreement)
      select $1,$4,course_version_id,id,$5,'activa','Matrícula de demostración' from cohort
    `,
      [academy.org, instructor.id, academy.id, student.org, student.id],
    );

    const support = users.get("soporte")!;
    await db.query(
      `
      with ticket as (
        insert into ops.support_tickets(organization_id,counterparty_org_id,code,subject,category,priority,status,requester_id,assignee_id,first_response_due,entity_type,entity_id)
        values($1,$5,'TKT-DEMO-001','Consulta sobre el acta de recepción','operacion','P3','asignado',$2,$3,now()+interval '8 hours','market_order',$4) returning id
      )
      insert into ops.ticket_messages(organization_id,counterparty_org_id,ticket_id,author_id,body)
      select $1,$5,id,$2,'Necesito revisar el acta y las diferencias del pedido ORD-WMS.' from ticket
    `,
      [purchaser.org, purchaser.id, support.id, order.id, support.org],
    );
    const hse = users.get("agd_hse")!;
    await db.query(
      "insert into ops.incident_reports(organization_id,code,kind,severity,summary,owner_id,created_by) values($1,'HSE-DEMO-001','hse','media','Precinto deteriorado durante la inspección de recepción. Revisar antes de mover el lote.',$2,$2)",
      [hse.org, hse.id],
    );
    await db.query(
      "insert into core.users(login,full_name,password_hash,status) values('flujo.solicitud.demo','Solicitud de alta · Demo',$1,'pendiente')",
      [await createPasswordHash(randomBytes(24).toString("base64url"))],
    );
    await db.query(
      "insert into ops.internal_jobs(kind,payload,run_at,status,attempts,last_error,unique_key) values('agd.expire-custody-reservations','{}',now(),'fallido',3,'Fallo simulado del escenario de demostración','workflow-demo-expiry')",
    );
    await db.query(
      `
      insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until)
      select organization_id,creditor_org_id,'certificate',certificate_id,'read','Consulta del histórico de la garantía demo','garantia',id,now()+interval '30 days'
      from agd.pledges where creditor_org_id=$1 and status='liberada'
    `,
      [users.get("acreedor")!.org],
    );
    await db.query(
      `
      insert into core.port_facilities(facility_id,terminal_id)
      select $1,m.recinto_id from core.memberships m join core.users u on u.id=m.user_id where u.login='plan.tos'
    `,
      [branches[0].recintos[0]],
    );

    const pdf = new PDFDocument();
    const chunks: Buffer[] = [];
    const rendered = new Promise<Buffer>((resolve, reject) => {
      pdf.on("data", (chunk) => chunks.push(chunk));
      pdf.on("error", reject);
      pdf.on("end", () => resolve(Buffer.concat(chunks)));
    });
    pdf.fontSize(20).text("AGD - Evidencia de demostración").moveDown();
    pdf
      .fontSize(12)
      .text(
        "Documento sintético para practicar la operación. Sin validez comercial ni jurídica.",
      );
    pdf.end();
    const bytes = await rendered;
    const store = new FileStore(files);
    const place = async (content: Buffer) => {
      const staged = await store.stage(Readable.from([content]));
      const reference = store.target(staged, false);
      await store.promote(staged, reference);
      return [reference, content.length, staged.hash];
    };
    const evidence = await place(bytes);
    await db.query(
      "update docs.document_versions set storage_ref=$1,size_bytes=$2,sha256=$3 where storage_ref='fixture'",
      evidence,
    );
    const photo = await readFile(
      new URL("../../web/public/terminal-logistica.webp", import.meta.url),
    );
    await db.query(
      "update docs.document_versions set storage_ref=$1,size_bytes=$2,sha256=$3 where storage_ref='fixture-foto'",
      await place(photo),
    );
    const reviewer = users.get("revisor_documental")!;
    await db.query(
      `
      with document as (
        insert into docs.documents(organization_id,code,type_code,title,issuer_name)
        values($1,'DOC-DEMO-REVISION','AGD-AGD-DOC-INF-004','Anexo de custodia pendiente de revisión','Operación de demostración')
        returning id
      ), version as (
        insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,size_bytes,storage_ref,original_name,status,uploaded_by)
        select $1,id,1,$5,'application/pdf',$4,$3,'anexo-demo.pdf','en_revision',$2 from document
        returning id,document_id
      ) update docs.documents d set current_version_id=v.id from version v where d.id=v.document_id
    `,
      [reviewer.org, supplier.id, ...evidence],
    );

    // Keep the demo usable for months: active mandates and contracts do not lapse in days.
    await db.query(
      "update docs.document_versions v set valid_until=current_date+180 from customs.mandates m where m.version_id=v.id and m.status='vigente' and v.valid_until is not null",
    );
    await db.query(
      "update customs.mandates set valid_until=current_date+180 where status='vigente'",
    );
    await db.query(
      "update agd.deposit_contracts set ends_on=greatest(ends_on,current_date+180) where status='vigente'",
    );

    await db.query(
      "update fiscal.tax_rule_versions set valid_until=null where status='vigente'",
    );

    // Pending inspections move from the blocked integration account to the demo inspector.
    await db.query(
      "update customs.selectivity set inspector_id=u.id,inspector_name=u.full_name from core.users u where u.id=$1 and released_at is null",
      [users.get("reconocedor")!.id],
    );

    // The logistics operator coordinates its own client's storage.
    const operator = users.get("operador_logistico")!;
    await db.query(
      `
      with cart as (
        insert into market.carts(user_id,currency,status,organization_id)
        values($1,'USD','convertido',$2) returning id
      ), placed as (
        insert into market.orders(cart_id,code,currency,total,status,confirmed_by,confirmed_at,terms_hash,organization_id)
        select id,'ORD-OPL-001','USD',180,'en_ejecucion',$1,now(),'demo-terminos-operador',$2 from cart returning id
      ), part as (
        insert into market.seller_orders(order_id,code,seller_name,customer_name,currency,total,status,organization_id,counterparty_org_id)
        select placed.id,'SUB-OPL-001',s.trade_name,c.trade_name,'USD',180,'en_ejecucion',$3,$2
        from placed, core.organizations s, core.organizations c where s.id=$3 and c.id=$2 returning id
      )
      insert into market.order_items(seller_order_id,listing_id,executor,description,charge_basis,quantity,days,uom_code,unit_price,line_total,organization_id,counterparty_org_id)
      select part.id,l.id,'agd','Recepción y custodia de pallets para un cliente del operador','unidad_dia',75,3,'PAL',0.80,180,$3,$2
      from part, market.listings l where l.slug='deposito-flujo-demo'
    `,
      [operator.id, operator.org, supplier.org],
    );

    // A container waits in the terminal yard for its transfer.
    await db.query(
      `
      with site as (
        select id,organization_id from tos.terminals order by id limit 1
      ), box as (
        insert into tos.containers(number,iso_type,teu,tare_kg,max_gross_kg,shipping_line,organization_id)
        select 'MSKU7319021','42G1',2,3800,32500,'Naviera de demostración',organization_id from site returning id,organization_id
      ), visit as (
        insert into tos.container_visits(terminal_id,container_id,inbound_call_id,cargo_class,seal_number,gross_weight_kg,bl_number,status,condition,entered_at,organization_id,counterparty_org_id)
        select site.id,box.id,(select id from tos.vessel_calls where status='operando' order by id limit 1),'GENERAL','S7',18500,'BL-DEMO-7','en_patio','bueno',now(),box.organization_id,$2
        from site, box returning id,organization_id
      )
      insert into tos.yard_placements(visit_id,slot_id,period,kind,placed_by,organization_id)
      select visit.id,(select s.id from tos.yard_slots s order by s.bay,s.row_no,s.tier limit 1),tstzrange(now(),null),'ocupacion',$1,visit.organization_id from visit
    `,
      [users.get("tos_patio")!.id, order.buyer],
    );
    await db.query("commit");
  } catch (error) {
    await db.query("rollback");
    throw error;
  }

  const summary = {
    database: String(
      (await db.query("select current_database() name")).rows[0].name,
    ),
    files,
    password,
    accounts: [...users.values()].map(({ login, mfa }) => ({ login, mfa })),
  };
  await writeFile(
    join(files, "accesos.json"),
    JSON.stringify(summary, null, 2),
    { mode: 0o600, flag: "wx" },
  );
  await writeFile(
    new URL("../../../var/demos/latest.json", import.meta.url),
    JSON.stringify({ database: summary.database, files }),
  );
  console.log(
    "39 cuentas de demostración. Accesos en " + join(files, "accesos.json"),
  );
}
