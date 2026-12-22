# ERP propio y pagos

**Módulos:** `erp-core` y `payments` · **Esquema:** `erp` · **Etapa:** E5 · **Épicas:** EP-06 y otra no recuperada · **Fuentes:** RE-001 pp. 38, 58, 68, 81, 96–97, 108, 117; GOB p. 13

## Propósito y límites

Se entrega en dos partes. **E5a:** factura, cobro, conciliación, contabilidad y liquidación. **E5b:** compras, pagos a terceros y presupuesto, que no hacen falta para el primer cliente y esperan al documento AGD-ERP-EBOOK-001.

Convierte lo ejecutado en obligaciones, cobros y contabilidad. Odoo es solo una referencia funcional: no se instala ni se conecta.

- La factura es **administrativa**. No sustituye a una factura fiscal; si existe, esta se adjunta como evidencia.
- Registra pagos hechos fuera del sistema. No mueve dinero.
- Cada organización lleva su propia contabilidad.

**Frontera con el Marketplace:** el marketplace calcula comisión y liquidación; el ERP factura, cobra y contabiliza.

## Dos ciclos

```mermaid
flowchart LR
  subgraph Cobro
    A[Cargo aprobado] --> B[Factura] --> C[Comprobante aportado] --> D[Revisión de tesorería] --> E[Aplicación] --> F[Asiento]
  end
  subgraph Compra
    G[Requisición] --> H[Orden de compra] --> I[Conformidad] --> J[Factura del proveedor] --> K[Orden de pago] --> L[Asiento]
  end
  F --> M[Conciliación bancaria]
  L --> M
  M --> N[Cierre del período]
```

## Estados

| Entidad         | Transición                                       | Quién               | Condición                                                                                                |
| --------------- | ------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------- |
| Factura         | `borrador` → `emitida`                           | Finanzas            | Cargos aprobados y período abierto; asigna número                                                        |
| Factura         | `emitida` → `parcial` → `pagada`                 | Sistema             | Saldo = total − pagado − acreditado; `pagada` cuando llega a cero                                        |
| Factura         | `emitida` → `anulada`                            | Finanzas            | Nota de crédito por el total, sin pagos aplicados; nunca se borra. Sus cargos pueden facturarse de nuevo |
| Pago            | `pendiente` → `en_verificacion`                  | Cliente             | Adjunta comprobante                                                                                      |
| Pago            | `en_verificacion` → `aprobado` o `rechazado`     | Tesorería           | Persona distinta de quien lo registró; motivo si rechaza                                                 |
| Asiento         | `borrador` → `contabilizado` → `revertido`       | Contador            | Cuadra y el período está abierto; revertir crea otro asiento                                             |
| Período         | `abierto` → `en_cierre` → `cerrado`              | Contador y gerencia | Sin asientos en borrador ni conciliaciones pendientes                                                    |
| Orden de compra | `borrador` → `aprobada` → `recibida` → `cerrada` | Compras y gerencia  | Aprobación según monto                                                                                   |

## Modelo de datos

```sql
create table erp.accounting_periods (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), period daterange not null,
  status text not null default 'abierto' check (status in ('abierto','en_cierre','cerrado')), closed_by uuid, closed_at timestamptz,
  exclude using gist (organization_id with =, period with &&));
create table erp.accounts (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, name text not null,
  kind text not null check (kind in ('activo','pasivo','patrimonio','ingreso','gasto','orden')), parent_id uuid references erp.accounts(id),
  accepts_entries boolean not null default true, active boolean not null default true, unique (organization_id, code));
create table erp.cost_centers (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, name text not null,
  recinto_id uuid references core.recintos(id), unique (organization_id, code));
create table erp.posting_rules (                     -- qué cuentas usa cada hecho
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), event_kind text not null,
  debit_account_id uuid not null references erp.accounts(id), credit_account_id uuid not null references erp.accounts(id),
  unique (organization_id, event_kind));
create table erp.journal_entries (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, entry_date date not null,
  period_id uuid not null references erp.accounting_periods(id), description text not null, functional_currency text not null references core.currencies(code),
  source_type text not null, source_id uuid not null, status text not null default 'borrador' check (status in ('borrador','contabilizado','revertido')),
  reverses_id uuid unique references erp.journal_entries(id), posted_by uuid, posted_at timestamptz, unique (organization_id, code));
create unique index one_entry_per_source on erp.journal_entries (organization_id, source_type, source_id) where reverses_id is null;
create table erp.journal_lines (
  id uuid primary key default uuidv7(), entry_id uuid not null references erp.journal_entries(id), line_no int not null,
  account_id uuid not null references erp.accounts(id), cost_center_id uuid references erp.cost_centers(id), party_org_id uuid references core.organizations(id),
  debit numeric(18,2) not null default 0 check (debit >= 0), credit numeric(18,2) not null default 0 check (credit >= 0),
  original_currency text references core.currencies(code), original_amount numeric(18,2), exchange_rate_id uuid references core.exchange_rates(id),
  unique (entry_id, line_no), check ((debit = 0) <> (credit = 0)));

create table erp.invoices (                          -- organization_id = emisor; contraparte = cliente
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), number text,
  kind text not null default 'factura' check (kind in ('factura','nota_credito','nota_debito')), related_invoice_id uuid references erp.invoices(id),
  seller_order_id uuid references market.seller_orders(id), currency text not null references core.currencies(code), issued_on date, due_on date,
  subtotal numeric(18,2) not null default 0, tax numeric(18,2) not null default 0, total numeric(18,2) generated always as (subtotal + tax) stored,
  paid numeric(18,2) not null default 0, credited numeric(18,2) not null default 0, status text not null default 'borrador'
    check (status in ('borrador','emitida','parcial','pagada','anulada')),
  fiscal_document_id uuid references docs.documents(id), unique (organization_id, kind, number),
  check (paid >= 0 and credited >= 0 and paid + credited <= subtotal + tax), check (kind = 'factura' or related_invoice_id is not null),
  check (status = 'borrador' or (number is not null and issued_on is not null)));
create table erp.invoice_lines (
  id uuid primary key default uuidv7(), invoice_id uuid not null references erp.invoices(id), line_no int not null, description text not null,
  charge_id uuid references agd.custody_charges(id), order_item_id uuid references market.order_items(id),
  quantity numeric(18,4) not null, days int, unit_price numeric(20,6) not null, amount numeric(18,2) not null, voided_at timestamptz, unique (invoice_id, line_no));   -- voided_at: factura anulada, se puede refacturar
create unique index one_invoice_per_charge on erp.invoice_lines (charge_id) where charge_id is not null and voided_at is null;
alter table erp.invoice_lines add column execution_id uuid references market.executions(id), add check (num_nonnulls(charge_id, execution_id) <= 1);
create unique index one_invoice_per_execution on erp.invoice_lines (execution_id) where execution_id is not null and voided_at is null;

create table erp.bank_accounts (
  id uuid primary key default uuidv7(), name text not null, bank_name text not null, masked_number text not null,
  currency text not null references core.currencies(code), account_id uuid references erp.accounts(id), active boolean not null default true);
create table erp.payment_intents (                   -- el cliente avisa que pagará
  id uuid primary key default uuidv7(), invoice_id uuid not null references erp.invoices(id), amount numeric(18,2) not null check (amount > 0),
  expected_on date not null, status text not null default 'abierta' check (status in ('abierta','cumplida','vencida','cancelada')));
create table erp.payments (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null,
  direction text not null default 'cobro' check (direction in ('cobro','pago')), bank_account_id uuid references erp.bank_accounts(id),
  payer_bank text not null, reference text not null, currency text not null references core.currencies(code), amount numeric(18,2) not null check (amount > 0),
  allocated numeric(18,2) not null default 0, paid_on date not null, document_id uuid not null references docs.documents(id),
  status text not null default 'en_verificacion' check (status in ('pendiente','en_verificacion','aprobado','rechazado')),
  registered_by uuid not null, reviewed_by uuid, rejection_reason text,
  check (allocated between 0 and amount), check (reviewed_by is null or reviewed_by <> registered_by),
  check (status <> 'rechazado' or rejection_reason is not null));
create unique index payment_reference_uq on erp.payments (organization_id, direction, lower(payer_bank), lower(reference)) where status <> 'rechazado';
create table erp.payment_allocations (
  id uuid primary key default uuidv7(), payment_id uuid not null references erp.payments(id), invoice_id uuid not null references erp.invoices(id),
  amount numeric(18,2) not null check (amount > 0), allocated_by uuid not null, unique (payment_id, invoice_id));
create table erp.bank_statement_lines (              -- extracto cargado a mano
  id uuid primary key default uuidv7(), bank_account_id uuid not null references erp.bank_accounts(id), document_id uuid not null references docs.documents(id),
  line_no int not null, booked_on date not null, reference text not null, description text, amount numeric(18,2) not null, unique (document_id, line_no));
create table erp.reconciliation_lines (
  id uuid primary key default uuidv7(), statement_line_id uuid not null references erp.bank_statement_lines(id), payment_id uuid references erp.payments(id),
  amount numeric(18,2) not null, difference numeric(18,2) not null default 0, difference_reason text, reconciled_by uuid not null,
  check (difference = 0 or difference_reason is not null));

create table erp.approval_limits (
  id uuid primary key default uuidv7(), role_id uuid not null references core.roles(id), operation text not null,
  currency text not null references core.currencies(code), max_amount numeric(18,2) not null);
create table erp.purchase_requests (
  id uuid primary key default uuidv7(), code text not null, justification text not null, cost_center_id uuid references erp.cost_centers(id),
  status text not null default 'borrador' check (status in ('borrador','solicitada','aprobada','rechazada','atendida')), requested_by uuid not null,
  approved_by uuid, check (approved_by is null or approved_by <> requested_by));
create table erp.purchase_orders (
  id uuid primary key default uuidv7(), code text not null, request_id uuid references erp.purchase_requests(id), supplier_party_id uuid not null references core.parties(id),
  currency text not null references core.currencies(code), total numeric(18,2) not null, status text not null default 'borrador'
    check (status in ('borrador','aprobada','recibida','cerrada','cancelada')), prepared_by uuid not null, approved_by uuid,
  check (approved_by is null or approved_by <> prepared_by));
create table erp.purchase_order_lines (
  id uuid primary key default uuidv7(), purchase_order_id uuid not null references erp.purchase_orders(id), line_no int not null, description text not null,
  quantity numeric(18,4) not null, received_qty numeric(18,4) not null default 0, unit_price numeric(20,6) not null, amount numeric(18,2) not null,
  unique (purchase_order_id, line_no), check (received_qty <= quantity));
create table erp.acceptances (                       -- conformidad de bien o servicio
  id uuid primary key default uuidv7(), purchase_order_line_id uuid not null references erp.purchase_order_lines(id), quantity numeric(18,4) not null,
  accepted_by uuid not null, accepted_on date not null, document_id uuid references docs.documents(id));
create table erp.vendor_bills (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), supplier_party_id uuid not null references core.parties(id),
  purchase_order_id uuid references erp.purchase_orders(id), settlement_id uuid references market.settlements(id), number text not null,
  currency text not null references core.currencies(code), subtotal numeric(18,2) not null, tax numeric(18,2) not null default 0, due_on date not null,
  status text not null default 'registrada' check (status in ('registrada','aprobada','pagada','anulada')), document_id uuid not null references docs.documents(id),
  unique (organization_id, supplier_party_id, number));
create table erp.payment_orders (                    -- instrucción para pagar fuera del sistema
  id uuid primary key default uuidv7(), code text not null, vendor_bill_id uuid not null references erp.vendor_bills(id), amount numeric(18,2) not null check (amount > 0),
  status text not null default 'preparada' check (status in ('preparada','autorizada','ejecutada','anulada')), prepared_by uuid not null,
  authorized_by uuid, payment_id uuid references erp.payments(id), check (authorized_by is null or authorized_by <> prepared_by),
  check (status <> 'ejecutada' or payment_id is not null));
create table erp.budgets (
  id uuid primary key default uuidv7(), cost_center_id uuid not null references erp.cost_centers(id), account_id uuid not null references erp.accounts(id),
  period daterange not null, amount numeric(18,2) not null, approved_by uuid);

create function erp.check_entry_balance() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; v_status text; v_period text; v_debit numeric; v_credit numeric;
begin
  v_entry := case when tg_table_name = 'journal_entries' then new.id else (to_jsonb(new) ->> 'entry_id')::uuid end;
  select e.status, p.status into v_status, v_period from erp.journal_entries e
    join erp.accounting_periods p on p.id = e.period_id where e.id = v_entry;
  if v_status = 'borrador' then return null; end if;
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_debit, v_credit from erp.journal_lines where entry_id = v_entry;
  if v_debit <> v_credit or v_debit = 0 then
    raise exception 'asiento % descuadrado: % / %', v_entry, v_debit, v_credit using errcode = '23514'; end if;
  if v_period = 'cerrado' then raise exception 'período cerrado' using errcode = '23514'; end if;
  return null;
end $$;
alter function erp.check_entry_balance() owner to agd_security;
create constraint trigger entry_balance after insert or update on erp.journal_entries
  deferrable initially deferred for each row execute function erp.check_entry_balance();
create constraint trigger line_balance after insert or update on erp.journal_lines
  deferrable initially deferred for each row execute function erp.check_entry_balance();

select core.register_table(t::regclass, 'propia') from unnest(array['erp.accounting_periods','erp.accounts','erp.cost_centers','erp.posting_rules',
  'erp.journal_entries','erp.journal_lines','erp.bank_accounts','erp.bank_statement_lines','erp.reconciliation_lines','erp.approval_limits',
  'erp.purchase_requests','erp.purchase_orders','erp.purchase_order_lines','erp.acceptances','erp.vendor_bills','erp.payment_orders','erp.budgets']) t;
select core.register_table(t::regclass, 'bilateral') from unnest(array['erp.invoices','erp.invoice_lines','erp.payment_intents',
  'erp.payments','erp.payment_allocations']) t;
```

Tres garantías están en la base de datos: un asiento contabilizado cuadra, un cargo no está en dos facturas vivas y una referencia de pago no se repite en el mismo banco.

## Asientos automáticos

Cada hecho usa una `posting_rule`. Las cuentas son configurables; esta tabla es el mínimo que debe existir.

| Hecho                         | Debe                         | Haber                 |
| ----------------------------- | ---------------------------- | --------------------- |
| Factura emitida               | Cuentas por cobrar           | Ingresos por servicio |
| Pago de cliente aprobado      | Banco                        | Cuentas por cobrar    |
| Comisión de la plataforma     | Cuentas por cobrar prestador | Ingresos por comisión |
| Factura de proveedor aprobada | Gasto o inventario propio    | Cuentas por pagar     |
| Pago a proveedor              | Cuentas por pagar            | Banco                 |
| Nota de crédito               | Ingresos por servicio        | Cuentas por cobrar    |

**La mercancía en custodia no entra en el balance**, porque no pertenece al AGD. Su valor declarado se controla en cuentas de orden. Los impuestos se agregan como línea cuando exista una regla aprobada.

## Caso GOB-DEMO-001

| Prestador  |      Factura | Comisión 5 % |         Neto |
| ---------- | -----------: | -----------: | -----------: |
| AGD        |       382,20 |        19,11 |       363,09 |
| Terminal   |       605,00 |        30,25 |       574,75 |
| Transporte |       220,00 |        11,00 |       209,00 |
| **Total**  | **1.207,20** |    **60,36** | **1.146,84** |

Son tres facturas, una por prestador. El pago de 300,00 se aplica a la del AGD y deja 82,20.

Las fuentes no dicen quién recibe el dinero del cliente. Se propone que **cada prestador cobre directamente** y la plataforma les facture la comisión ([D13](../05-pendientes-y-decisiones.md)). Si la plataforma cobrara todo, manejaría fondos ajenos, con obligaciones legales distintas.

## Comandos

| Comando                                                                    | Permiso                    | Reglas                                                                              |
| -------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| `POST /v1/erp/invoices/from-charges`                                       | `erp.invoice.create`       | Cargos aprobados, del mismo cliente y moneda                                        |
| `POST /v1/erp/invoices/from-executions`                                    | `erp.invoice.create`       | Ejecuciones aceptadas, del mismo cliente y moneda                                   |
| `POST /v1/erp/invoices/{id}/issue`                                         | `erp.invoice.issue`        | Numeración continua por organización; crea el asiento                               |
| `POST /v1/erp/invoices/{id}/credit-notes`                                  | `erp.invoice.issue`        | No supera el saldo; si ya se cobró, la devolución es una orden de pago              |
| `POST /v1/erp/payment-evidence`                                            | `payments.evidence.create` | Idempotente; 409 `DUPLICATE_REFERENCE` si se repite con el mismo banco emisor (Q08) |
| `POST /v1/erp/payments/{id}/review`                                        | `payments.payment.review`  | Otra persona; aprobar y aplicar ocurren juntos                                      |
| `POST /v1/erp/bank-statements`                                             | `payments.bank.reconcile`  | CSV o XLSX con vista previa; rechaza líneas repetidas                               |
| `POST /v1/erp/reconciliations`                                             | `payments.bank.reconcile`  | Propone coincidencias; una persona confirma                                         |
| `POST`, `PATCH /v1/erp/accounts[/{id}]`, `/cost-centers`, `/posting-rules` | `erp.account.manage`       | No se elimina una cuenta con movimientos                                            |
| `POST /v1/erp/journal-entries/{id}/post`                                   | `erp.entry.post`           | Cuadra y período abierto                                                            |
| `POST /v1/erp/journal-entries/{id}/reverse`                                | `erp.entry.post`           | Motivo; fecha en período abierto                                                    |
| `POST /v1/erp/purchase-requests`                                           | `erp.purchase.request`     | Justificación y centro de costo                                                     |
| `POST /v1/erp/payment-orders`                                              | `payments.order.prepare`   | Factura del proveedor aprobada, o devolución a un cliente                           |
| `POST /v1/erp/purchase-orders/{id}/approve`                                | `erp.purchase.approve`     | Dentro del límite del rol                                                           |
| `POST /v1/erp/payment-orders/{id}/authorize`                               | `payments.order.authorize` | Segundo factor; otra persona                                                        |
| `POST /v1/erp/periods/{id}/close`                                          | `erp.period.close`         | 422 con la lista de pendientes                                                      |

**Emite:** `erp.invoice.issued`, `erp.payment.approved`, `erp.entry.posted`, `erp.bill.approved`, `erp.period.closed`.
**Escucha:** `agd.charge.approved`, `tos.service.completed`, `lms.enrollment.completed` y `market.settlement.reviewed`.

Un pago aprobado **no** cambia custodia, aduana ni liberación. Si el contrato bloquea la salida por deuda, `payments` expone el saldo mediante una consulta y `agd-release` lo aplica como control comercial, separado de la condición F ([regla](08-liberacion.md#las-ocho-condiciones)).

## Pantallas

| Ruta                    | Contenido                                                                      |
| ----------------------- | ------------------------------------------------------------------------------ |
| `/app/agd/finanzas`     | Cargos por facturar, facturas, antigüedad de saldos y comprobantes por revisar |
| `/app/erp/contabilidad` | Asientos, mayor, balance de comprobación, conciliación y cierre                |
| `/app/compras`          | Facturas recibidas y carga de comprobantes                                     |
| `/app/ventas`           | Liquidaciones y comisiones                                                     |

## Historias

| Código   | Historia                                | Criterio de aceptación                                                   |
| -------- | --------------------------------------- | ------------------------------------------------------------------------ |
| CU-026   | Registrar comprobante                   | Repetir la referencia se rechaza y conserva el primero (Q08)             |
| CU-027   | Conciliar pago                          | El saldo cambia solo tras la aprobación de tesorería                     |
| CU-106   | Verificar comprobante contra obligación | Otra moneda o un exceso sobre el saldo se rechazan                       |
| P-ERP-01 | Configurar cuentas, centros y reglas    | Sin regla, el hecho queda en una bandeja y no se pierde                  |
| P-ERP-02 | Emitir factura administrativa           | Un cargo no puede facturarse dos veces                                   |
| P-ERP-03 | Emitir notas de crédito y débito        | La factura original no cambia                                            |
| P-ERP-04 | Contabilizar automáticamente            | Todo asiento cuadra y enlaza a su origen                                 |
| P-ERP-05 | Gestionar compras                       | Requisición, orden, conformidad y factura coinciden en cantidad y precio |
| P-ERP-06 | Autorizar y registrar pagos a terceros  | Quien prepara no autoriza                                                |
| P-ERP-07 | Conciliar banco                         | Una diferencia exige motivo                                              |
| P-ERP-08 | Cerrar el período                       | Después del cierre no se aceptan asientos con esa fecha                  |
| P-ERP-09 | Comparar presupuesto y ejecución        | Muestra desviación por centro de costo                                   |

Activos fijos, mantenimiento administrativo, nómina y proyectos (ERP-INF-017 y 018) no son necesarios para el piloto. Se proponen después de E8.
