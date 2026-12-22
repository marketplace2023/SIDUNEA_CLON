export async function seedRoleBoards(admin, digest, project) {
  const roles = await admin.query(
    "select code,org_kinds[1] kind,scope from core.roles where profile_code is not null order by profile_code",
  );
  const orgs = new Map();
  for (const { code, kind, scope } of roles.rows) {
    if (!orgs.has(kind)) {
      const organization =
        kind === "plataforma"
          ? await admin.query(
              "select id from core.organizations where kind='plataforma'",
            )
          : await admin.query(
              "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values($1,$1,$2,$3,'verificada') returning id",
              [
                "Prueba " + project + " " + kind,
                "J-" +
                  ((project === "desktop" ? 81000000 : 82000000) + orgs.size) +
                  "-5",
                kind,
              ],
            );
      const id = organization.rows[0].id;
      const site = ["agd", "terminal"].includes(kind)
        ? (
            await admin.query(
              "insert into core.recintos(organization_id,code,name,address,kind) values($1,'R01','Recinto','Prueba',$2) returning id",
              [id, kind === "agd" ? "almacen" : "terminal"],
            )
          ).rows[0].id
        : null;
      orgs.set(kind, { id, site });
    }
    const { id, site } = orgs.get(kind);
    await admin.query(
      `with actor as (insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id)
 insert into core.memberships(user_id,organization_id,recinto_id,role_id)
 select actor.id,$3,$4,r.id from actor cross join core.roles r where r.code=$5`,
      [
        "panel." + code.replaceAll("_", ".") + "." + project,
        digest,
        id,
        scope === "recinto" ? site : null,
        code,
      ],
    );
  }
}
