export async function seedDeposit(admin, digest, project, taxId) {
  const org = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'agd','verificada') returning id",
      ["Depósito " + project, taxId],
    )
  ).rows[0].id;
  const buyer = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'cliente','verificada') returning id",
      [
        "Cliente de depósito " + project,
        project === "desktop" ? "J-81721007-5" : "J-81721008-5",
      ],
    )
  ).rows[0].id;
  const recinto = (
    await admin.query(
      "insert into core.recintos(organization_id,code,name,address,kind) values($1,'DEP','Recinto de depósito','Prueba','almacen') returning id",
      [org],
    )
  ).rows[0].id;
  const agency = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'agente_aduanal','verificada') returning id",
      [
        "Agencia " + project,
        project === "desktop" ? "J-88171101-3" : "J-88171102-3",
      ],
    )
  ).rows[0].id;
  const port = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'terminal','verificada') returning id",
      [
        "Puerto " + project,
        project === "desktop" ? "J-88171601-3" : "J-88171602-3",
      ],
    )
  ).rows[0].id;
  const portSite = (
    await admin.query(
      "insert into core.recintos(organization_id,code,name,address,kind) values($1,'P1','Puerto','Costa','terminal') returning id",
      [port],
    )
  ).rows[0].id;
  const carrier = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'transportista','verificada') returning id",
      [
        "Fletes " + project,
        project === "desktop" ? "J-88171701-3" : "J-88171702-3",
      ],
    )
  ).rows[0].id;
  await admin.query(
    "insert into ops.reconciliation_items(organization_id,recinto_id,kind,entity_type,entity_id,reference,expected,found) values($1,$2,'wms_agd','lot',uuidv7(),'LOTE-E8','39 PAL','38 PAL')",
    [org, recinto],
  );
  const pilotOrg = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'agd','verificada') returning id",
      [
        "Piloto " + project,
        project === "desktop" ? "J-79108811-4" : "J-79108812-4",
      ],
    )
  ).rows[0].id;
  const pilotSite = (
    await admin.query(
      "insert into core.recintos(organization_id,code,name,address,kind) values($1,'PIL','Depósito piloto','Prueba','almacen') returning id",
      [pilotOrg],
    )
  ).rows[0].id;
  await admin.query(
    "insert into agd.agd_sites(organization_id,recinto_id,capacity_units,capacity_uom) values($1,$2,100,'PAL')",
    [pilotOrg, pilotSite],
  );
  const users = {};
  const academy = (
    await admin.query(
      "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,'academia','verificada') returning id",
      [
        "Academia " + project,
        project === "desktop" ? "J-88171901-3" : "J-88171902-3",
      ],
    )
  ).rows[0].id;
  for (const [name, organization, facility, roles] of [
    ["instructor", academy, null, ["instructor"]],
    ["academia", academy, null, ["academia"]],
    ["alumno", academy, null, ["alumno"]],
    ["viajes", carrier, null, ["transportista"]],
    ["puerta", port, portSite, ["tos_puerta"]],
    ["plan", port, portSite, ["tos_planificador"]],
    ["patio", port, portSite, ["tos_patio"]],
    ["agente", agency, null, ["agente_aduanal"]],
    ["legal-piloto", pilotOrg, null, ["agd_juridico"]],
    ["jefe-piloto", pilotOrg, pilotSite, ["agd_operaciones"]],
    ["legal", org, null, ["agd_juridico"]],
    ["contador", org, null, ["erp_contador"]],
    ["conciliador", org, null, ["agd_gerente"]],
    ["gerente", org, null, ["agd_gerente"]],
    ["finanzas", org, null, ["finanzas"]],
    ["comercial", org, null, ["agd_comercial"]],
    ["operaciones", org, recinto, ["agd_operaciones", "wms_supervisor"]],
    ["prioridades", org, recinto, ["agd_operaciones", "wms_supervisor"]],
    ["depositante", buyer, null, ["depositante"]],
    ["recepcion", org, recinto, ["agd_recepcion"]],
    ["conteo", org, recinto, ["wms_operario"]],
    ["reconteo", org, recinto, ["wms_operario"]],
  ]) {
    const login = `e2e.e3.${name}.${project}`;
    const user = (
      await admin.query(
        "insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id",
        [login, digest],
      )
    ).rows[0].id;
    users[name] = user;
    await admin.query(
      "insert into core.memberships(user_id,organization_id,recinto_id,role_id) select $1,$2,$3,id from core.roles where code=any($4::text[])",
      [user, organization, facility, roles],
    );
  }
  const suborder = (
    await admin.query(
      `
    with cart as (
      insert into market.carts(organization_id,user_id,currency,status) values($1,$2,'USD','convertido') returning id
    ), parent as (
      insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash)
      select $1,id,'ORD-DEMO','USD',130,$2,clock_timestamp(),repeat('a',64) from cart returning id
    )
    insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total)
    select $3,$1,id,'SUB-DEMO',$4,$5,'USD',130 from parent returning id
  `,
      [
        buyer,
        users.depositante,
        org,
        "Depósito " + project,
        "Cliente de depósito " + project,
      ],
    )
  ).rows[0].id;
  await admin.query(
    `
    insert into market.order_items(organization_id,counterparty_org_id,seller_order_id,executor,description,charge_basis,
      quantity,days,uom_code,unit_price,line_total)
    values($1,$2,$3,'agd','Almacenaje','unidad_dia',100,1,'PAL',1.30,130)
  `,
    [org, buyer, suborder],
  );
  for (const [type, code, title] of [
    ["AGD-SID-DOC-INF-001", "DOC-PUERTO", "Habilitación portuaria"],
    ["AGD-AGD-DOC-INF-002", "DOC-MANDATO", "Mandato de prueba"],
    ["AGD-AGD-DOC-INF-004", "DOC-CONTRATO", "Contrato firmado de prueba"],
    ["AGD-SID-DOC-INF-001", "DOC-HABILITACION", "Habilitación de prueba"],
  ]) {
    const owner =
      code === "DOC-MANDATO" ? buyer : code === "DOC-PUERTO" ? port : org;
    const document = (
      await admin.query(
        "insert into docs.documents(organization_id,code,type_code,title,issuer_name) values($1,$2,$3,$4,'Emisor de prueba') returning id",
        [owner, code, type, title],
      )
    ).rows[0].id;
    const version = (
      await admin.query(
        `
      insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,size_bytes,storage_ref,original_name,
        status,uploaded_by,valid_until)
      values($1,$2,1,repeat('a',64),'application/pdf',20,'fixture','prueba.pdf','aprobado',$3,current_date+180) returning id
    `,
        [
          owner,
          document,
          owner === buyer
            ? users.depositante
            : owner === port
              ? users.plan
              : users.comercial,
        ],
      )
    ).rows[0].id;
    await admin.query(
      "update docs.documents set current_version_id=$1 where id=$2",
      [version, document],
    );
    if (code === "DOC-HABILITACION" || owner === port)
      await admin.query(
        `
      insert into core.org_authorizations(organization_id,recinto_id,kind,number,issued_by,valid_from,valid_until,
        document_id,document_version_id,status,reviewed_by)
      values($1,$2,'Operación','HAB-DEMO','Emisor de prueba',current_date-2,current_date+90,$3,$4,'vigente',$5)
    `,
        [
          owner,
          owner === port ? portSite : recinto,
          document,
          version,
          owner === port ? users.patio : users.gerente,
        ],
      );
  }
}
