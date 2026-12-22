# Cumplimiento fiscal documental (SENIAT interno)

**Módulo:** `tax-compliance` · **Esquema:** `fiscal` · **Etapa:** evidencias y reglas en E4; libros, retenciones y declaraciones en E5 · **Épica:** EP-13 · **Fuentes:** RE-001 pp. 60, 70, 83, 100–101, 110, 124

> **Actualizado.** El manifiesto, la DAI, la DUA y el cálculo de tributos se describen en [Motor aduanero interno](06a-motor-aduanero.md). Ese documento manda donde haya diferencias.

> **Actualizado en el bloque 5.** La liquidación oficial, el comprobante por expediente y la exención manual se eliminaron. Los tributos de importación se pagan por boletín. Manda el [motor aduanero](06a-motor-aduanero.md) donde haya diferencias.

> **Actualizado en el bloque 7.** El arancel ya no es una regla tributaria: se carga y publica por ediciones. Ver [Arancel en línea](06a-motor-aduanero.md#arancel-en-línea).

## Propósito y límites

Organiza obligaciones, reglas con vigencia, cálculos referenciales y evidencias fiscales. Aporta la condición fiscal de la liberación.

No inventa tasas, no paga, no presenta declaraciones y no emite facturas fiscales. Esas prohibiciones aparecen de forma literal en la lámina AGD-MKT-SEN-INF-001.

## Conceptos

- **Regla tributaria:** fórmula y porcentaje con versión, fuente legal, vigencia y aprobación.
- **Tributos de la DUA:** cálculo automático al validar la DUA. Lleva la marca «Control interno, sin validez oficial».
- **Evidencia fiscal:** documento aportado, como una liquidación oficial, un comprobante o un acuse.

## Estados

| Entidad     | Transición                              | Quién              | Condición                                                                     |
| ----------- | --------------------------------------- | ------------------ | ----------------------------------------------------------------------------- |
| Regla       | `borrador` → `vigente` → `reemplazada`  | Jurídico AGD       | Fuente y fecha; no la aprueba quien la redactó                                |
| Liquidación | `calculada` → `revisada` u `observada`  | Contador           | Reglas vigentes en la fecha y una sola moneda                                 |
| Obligación  | `pendiente` → `documentada` → `cerrada` | Contador y revisor | Acuse o comprobante revisado                                                  |
| Obligación  | `pendiente` → `vencida`                 | Sistema            | Pasa la fecha sin evidencia                                                   |
| Evidencia   | `pendiente` → `conforme` u `observada`  | Revisor            | Documento aprobado; no es quien la registró. Si se observa, se registra otra  |
| Evidencia   | `conforme` → `revocada`                 | Sistema o revisor  | Su documento vence o se revoca, o hay un error; reevalúa las salidas abiertas |

## Modelo de datos

```sql
create table fiscal.tax_rule_versions (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  code text not null, version_no int not null, name text not null,
  concept text not null check (concept in ('arancel','tasa','iva','retencion_iva','retencion_islr','igtf','otro')),
  base_formula text not null check (base_formula in ('cif','cif_mas_arancel_y_tasa','monto_gravado','monto_retenido','fijo')),
  rate numeric(9,6), fixed_amount numeric(18,2), currency text references core.currencies(code), applies_to jsonb not null default '{}',
  legal_source text not null, valid_from date not null, valid_until date, drafted_by uuid not null, approved_by uuid,
  status text not null default 'borrador' check (status in ('borrador','vigente','reemplazada')), unique (organization_id, code, version_no),
  check ((base_formula = 'fijo') = (fixed_amount is not null and rate is null)),
  check (status = 'borrador' or (approved_by is not null and approved_by <> drafted_by)),
  exclude using gist (organization_id with =, code with =, daterange(valid_from, valid_until, '[)') with &&) where (status = 'vigente'));
create table fiscal.tax_profiles (
  id uuid primary key default uuidv7(), organization_id uuid not null unique references core.organizations(id),
  taxpayer_kind text not null, is_withholding_agent boolean not null default false, document_id uuid references docs.documents(id),
  reviewed_by uuid, valid_until date);
create table fiscal.liquidation_runs (               -- organization_id = AGD; contraparte = importador
  id uuid primary key default uuidv7(), code text not null, case_id uuid not null references customs.customs_cases(id),
  declaration_id uuid not null references customs.customs_declaration_refs(id), currency text not null references core.currencies(code),
  calculated_on date not null, cif numeric(18,2) not null, total numeric(18,2) not null, input_hash char(64) not null,
  status text not null default 'calculada' check (status in ('calculada','revisada','observada','reemplazada')),
  calculated_by uuid not null, reviewed_by uuid, check (reviewed_by is null or reviewed_by <> calculated_by));
create table fiscal.liquidation_lines (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  run_id uuid not null references fiscal.liquidation_runs(id), rule_id uuid not null references fiscal.tax_rule_versions(id),
  sequence int not null, base_amount numeric(18,2) not null, rate numeric(9,6), amount numeric(18,2) not null, unique (run_id, sequence));
create table fiscal.fiscal_evidence (
  id uuid primary key default uuidv7(), case_id uuid references customs.customs_cases(id), obligation_id uuid,
  kind text not null check (kind in ('liquidacion_oficial','comprobante_tributo','acuse','retencion','factura_fiscal','otro')),
  official_reference text not null, amount numeric(18,2), currency text references core.currencies(code), issued_on date not null,
  document_id uuid not null references docs.documents(id), recorded_by uuid not null, reviewed_by uuid,
  status text not null default 'pendiente' check (status in ('pendiente','conforme','observada','revocada')),
  check (reviewed_by is null or reviewed_by <> recorded_by));
create table fiscal.tax_payment_links (              -- evidencia que cubre una liquidación oficial
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  assessment_id uuid not null references fiscal.fiscal_evidence(id), payment_evidence_id uuid not null references fiscal.fiscal_evidence(id),
  amount numeric(18,2) not null check (amount > 0), unique (assessment_id, payment_evidence_id), check (assessment_id <> payment_evidence_id));
create table fiscal.obligations (
  id uuid primary key default uuidv7(), code text not null, concept text not null, period daterange not null, due_on date not null,
  status text not null default 'pendiente' check (status in ('pendiente','documentada','cerrada','vencida')), owner_id uuid references core.users(id));
alter table fiscal.fiscal_evidence add foreign key (obligation_id) references fiscal.obligations(id);
create table fiscal.withholdings (
  id uuid primary key default uuidv7(), number text not null, concept text not null check (concept in ('iva','islr')),
  direction text not null check (direction in ('emitida','recibida')), party_id uuid not null references core.parties(id),
  base_amount numeric(18,2) not null, rate numeric(9,6) not null, amount numeric(18,2) not null, rule_id uuid references fiscal.tax_rule_versions(id),
  document_id uuid references docs.documents(id), withheld_on date not null);
create table fiscal.tax_books (
  id uuid primary key default uuidv7(), kind text not null check (kind in ('compras','ventas')), period daterange not null,
  status text not null default 'abierto' check (status in ('abierto','revisado','cerrado')), closed_by uuid);
create table fiscal.tax_book_entries (
  id uuid primary key default uuidv7(), book_id uuid not null references fiscal.tax_books(id), line_no int not null,
  source_type text not null, source_id uuid not null, party_name text not null, party_tax_id text, document_number text not null,
  issued_on date not null, taxable numeric(18,2) not null, exempt numeric(18,2) not null default 0, tax numeric(18,2) not null,
  unique (book_id, line_no), unique (book_id, source_type, source_id));
create table fiscal.tax_returns (                    -- declaración presentada fuera del sistema
  id uuid primary key default uuidv7(), obligation_id uuid not null references fiscal.obligations(id),
  internal_total numeric(18,2) not null, filed_total numeric(18,2), receipt_document_id uuid references docs.documents(id), filed_on date);
create table fiscal.authority_requests (             -- requerimientos y respuestas
  id uuid primary key default uuidv7(), reference text not null, received_on date not null, due_on date not null, subject text not null,
  document_id uuid not null references docs.documents(id), response_document_id uuid references docs.documents(id),
  status text not null default 'recibido' check (status in ('recibido','en_respuesta','respondido','cerrado')));

select core.register_table('fiscal.tax_rule_versions', 'publicable');   -- cada AGD aprueba las suyas
select core.register_table('fiscal.liquidation_runs', 'delegada', 'customs_case', 'case_id');
select core.register_table('fiscal.liquidation_lines', 'delegada', 'customs_case', 'case_id');
select core.register_table('fiscal.fiscal_evidence', 'delegada', 'customs_case', 'case_id');
create unique index fiscal_reference_uq on fiscal.fiscal_evidence (organization_id, kind, official_reference) where status <> 'revocada';
select core.register_table('fiscal.tax_payment_links', 'delegada', 'customs_case', 'case_id');
select core.register_table(t::regclass, 'propia') from unnest(array['fiscal.tax_profiles','fiscal.obligations','fiscal.withholdings',
  'fiscal.tax_books','fiscal.tax_book_entries','fiscal.tax_returns','fiscal.authority_requests']) t;
```

La base de datos impide dos versiones vigentes de una misma regla con fechas solapadas.

## Cálculo referencial

Las reglas se aplican en este orden. Cada línea se redondea antes de pasar a la siguiente.

| Paso | Concepto | Fórmula              | Ejemplo didáctico de la lámina |
| ---: | -------- | -------------------- | -----------------------------: |
|    1 | CIF      | FOB + flete + seguro |                      11.000,00 |
|    2 | Arancel  | CIF × 10 %           |                       1.100,00 |
|    3 | Tasa     | Monto fijo           |                          50,00 |
|    4 | Base IVA | CIF + arancel + tasa |                      12.150,00 |
|    5 | IVA      | Base × 16 %          |                       1.944,00 |
|      | Total    | Arancel + tasa + IVA |                   **3.094,00** |

**Los porcentajes son hipotéticos** y sirven solo como prueba automática (RE-001 p. 124). Otra lámina (p. 122) excluye la tasa de la base y obtiene 3.036,00. En la implementación, excluir 50 solo de la base del IVA da 3.086,00. Para reproducir 3.036,00 se omite la tasa también del total. Por eso la composición de la base es parte de la regla con versión y no está escrita en el código.

`input_hash` resume datos y versiones de reglas. La misma entrada produce siempre el mismo resultado.

## Comandos

| Comando                                    | Permiso                  | Reglas                                                                                                     |
| ------------------------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `POST /v1/fiscal/rules`                    | `fiscal.rule.draft`      | Fuente legal obligatoria                                                                                   |
| `POST /v1/fiscal/rules/{id}/approve`       | `fiscal.rule.approve`    | Otra persona; cierra la versión anterior el día previo                                                     |
| `POST /v1/fiscal/liquidations`             | `fiscal.liquidation.run` | 422 `RULE_EXPIRED`, `RULE_WITHOUT_SOURCE` o `MIXED_CURRENCY`                                               |
| `POST /v1/fiscal/liquidations/{id}/review` | `fiscal.evidence.review` | No la revisa quien la calculó                                                                              |
| `POST /v1/fiscal/evidence`                 | `fiscal.evidence.record` | 409 si la empresa ya registró esa referencia. Si la usa otra empresa, avisa solo al personal de plataforma |
| `POST /v1/fiscal/evidence/{id}/review`     | `fiscal.evidence.review` | Conforme u observada                                                                                       |
| `POST /v1/fiscal/obligations/{id}/close`   | `fiscal.evidence.review` | Acuse conforme                                                                                             |
| `POST /v1/fiscal/books/{id}/close`         | `fiscal.book.close`      | Sin diferencias con el ERP o con diferencias justificadas                                                  |

**Emite:** `fiscal.evidence.reviewed`, `fiscal.rule.activated`, `fiscal.obligation.overdue`.
**Escucha:** `erp.invoice.issued` y `erp.bill.approved`, cuya carga trae los importes que alimentan los libros; `docs.evidence.expired` y `docs.evidence.revoked`.

## Condición fiscal de la liberación

Se cumple cuando cada liquidación oficial aportada al expediente está conforme y sus comprobantes revisados cubren el total. Si el régimen no genera tributos, el revisor marca «no aplica» con justificación. Sin liquidación aportada, el resultado es **desconocido**, nunca cumplido. Si la custodia está declarada `no_sujeta`, el resultado es `no_aplica` y cita esa declaración revisada.

La deuda comercial con el AGD es otra cosa y no forma parte de esta condición ([D7](../05-pendientes-y-decisiones.md)).

## Pantallas

| Ruta                        | Contenido                                                                |
| --------------------------- | ------------------------------------------------------------------------ |
| `/app/erp/contabilidad`     | Pestañas de libros, retenciones y conciliación                           |
| `/app/aduanas/coordinacion` | Pestaña fiscal del expediente: cálculo, evidencias y cobertura           |
| `/app/agd/juridico`         | Requerimientos, plazos y respuestas                                      |
| Editor de reglas            | Versiones, comparación, fuente, vigencia y simulador con casos de prueba |

## Historias

| Código   | Historia                                | Criterio de aceptación                                                           |
| -------- | --------------------------------------- | -------------------------------------------------------------------------------- |
| CU-071   | Mantener regla tributaria con versión   | Una regla vencida bloquea el cálculo; un expediente anterior conserva su versión |
| CU-072   | Registrar evidencia de pago de tributos | Un comprobante parcial deja la condición sin cumplir                             |
| P-SEN-01 | Calcular liquidación referencial        | El ejemplo produce 3.094,00 y repetirlo da el mismo resultado                    |
| P-SEN-02 | Gestionar calendario de obligaciones    | Avisa antes de vencer y marca el vencimiento                                     |
| P-SEN-03 | Registrar retenciones de IVA e ISLR     | Concilian con la factura de origen                                               |
| P-SEN-04 | Generar libros de compras y ventas      | Cada línea enlaza a su documento; un libro cerrado no cambia                     |
| P-SEN-05 | Registrar declaración y acuse           | Muestra la diferencia entre el total interno y el presentado                     |
| P-SEN-06 | Atender requerimientos                  | No puede cerrarse sin respuesta adjunta                                          |
