# Marketplace

**Módulo:** `marketplace` · **Esquema:** `market` · **Etapa:** E2; reputación y liquidación en E5 · **Épicas:** EP-03, EP-04, EP-05 y parte de EP-06 · **Fuentes:** RE-001 pp. 9–13, 17–19, 26–30, 36–39, 63, 77, 104

## Propósito y límites

Es la entrada comercial: permite encontrar servicios, cotizar, contratar y seguir. Coordina a los demás motores, pero no ejecuta su trabajo. Confirmar un pedido **no** crea custodia, no registra un pago y no autoriza una salida.

## Proceso

```mermaid
flowchart LR
  B[Buscar] --> F[Ficha]
  F -->|tarifa publicada| C[Carrito]
  F -->|necesita precio| R[RFQ]
  R --> Q[Cotización v1..n]
  Q -->|aceptada| C
  C --> V{Revalidar precio,<br/>moneda y vigencia}
  V -->|cambió| N[Nueva aceptación]
  N --> V
  V -->|igual| O[Pedido principal]
  O --> S1[Subpedido AGD]
  O --> S2[Subpedido terminal]
  O --> S3[Subpedido transporte]
  S1 -.evento.-> E1[Contrato y orden de ingreso]
  S2 -.evento.-> E2[Servicio de terminal]
```

## Estados

| Entidad     | Transición                                  | Quién                             | Condición y efecto                                                      |
| ----------- | ------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------- |
| Publicación | `borrador` → `en_moderacion`                | Prestador                         | Empresa verificada, tarifa y descripción completas                      |
| Publicación | `en_moderacion` → `publicada` / `rechazada` | Moderador                         | Motivo si rechaza; al publicar se marca `is_public`                     |
| Publicación | `publicada` → `suspendida`                  | Moderador, o el prestador la suya | No afecta pedidos ya confirmados. Solo quien la suspendió la reanuda    |
| RFQ         | `abierta` → `respondida` → `adjudicada`     | Cliente y prestador               | También `vencida` o `cancelada`                                         |
| Cotización  | `emitida` → `aceptada`                      | Cliente                           | Dentro de la vigencia; congela la versión                               |
| Cotización  | `emitida` → `reemplazada`                   | Prestador                         | Emite una versión nueva                                                 |
| Subpedido   | `confirmado` → `en_ejecucion` → `cumplido`  | Prestador                         | Lo mueve el motor que ejecuta, por evento, o la conformidad del cliente |
| Subpedido   | `confirmado` → `cancelado`                  | Cliente o prestador               | Solo sin ejecución iniciada; después requiere acuerdo por ticket        |
| Pedido      | Calculado                                   | Sistema                           | `cumplido` cuando todos los subpedidos están cumplidos o cancelados     |

## Modelo de datos

```sql
create table market.categories (
  id uuid primary key default uuidv7(), slug text not null unique, name text not null,
  parent_id uuid references market.categories(id), engine text not null, sort int not null default 0);
create table market.seller_profiles (
  id uuid primary key default uuidv7(), organization_id uuid not null unique references core.organizations(id),
  slug text not null unique, headline text not null, description text not null, coverage text[] not null default '{}',
  rating_avg numeric(3,2), rating_count int not null default 0, commission_rule_id uuid);
create table market.seller_verifications (
  id uuid primary key default uuidv7(), seller_profile_id uuid not null references market.seller_profiles(id),
  kind text not null, document_id uuid references docs.documents(id), status text not null default 'pendiente'
    check (status in ('pendiente','aprobada','observada','vencida')), reviewed_by uuid, valid_until date);
create table market.catalog_items (
  id uuid primary key default uuidv7(), code text not null, name text not null, description text not null,
  kind text not null check (kind in ('servicio','producto','curso')),
  executor text not null check (executor in ('agd','wms','tos','lms','customs','fiscal','externo')),  -- quién ejecuta al confirmar
  specs jsonb not null default '{}');
create table market.catalog_variants (
  id uuid primary key default uuidv7(), catalog_item_id uuid not null references market.catalog_items(id),
  sku text not null, name text not null, uom_code text not null references core.uom(code));
create table market.listings (
  id uuid primary key default uuidv7(), catalog_item_id uuid not null references market.catalog_items(id),
  slug text not null unique, title text not null, recinto_id uuid references core.recintos(id),
  mode text not null check (mode in ('tarifa','cotizacion')),
  status text not null default 'borrador' check (status in ('borrador','en_moderacion','publicada','rechazada','suspendida')), suspended_by_org uuid,
  moderation_reason text, moderated_by uuid, search tsvector);
create index on market.listings using gin (search);
create table market.listing_categories (
  listing_id uuid not null references market.listings(id), category_id uuid not null references market.categories(id),
  primary key (listing_id, category_id));
create table market.price_lists (
  id uuid primary key default uuidv7(), name text not null, currency text not null references core.currencies(code),
  version_no int not null, valid_from date not null, valid_until date,
  status text not null default 'borrador' check (status in ('borrador','vigente','reemplazada')));
create table market.offers (                         -- precio de una variante en una lista
  id uuid primary key default uuidv7(), price_list_id uuid not null references market.price_lists(id),
  listing_id uuid not null references market.listings(id), variant_id uuid not null references market.catalog_variants(id),
  charge_basis text not null check (charge_basis in ('unidad','unidad_dia','servicio','peso')),
  unit_price numeric(20,6) not null check (unit_price >= 0), min_quantity numeric(18,4) not null default 1,
  unique (price_list_id, variant_id, charge_basis));
create table market.availability_slots (
  id uuid primary key default uuidv7(), listing_id uuid not null references market.listings(id),
  period tstzrange not null, capacity numeric(18,4) not null check (capacity >= 0),
  committed numeric(18,4) not null default 0, check (committed between 0 and capacity));
create table market.favorites (
  user_id uuid not null references core.users(id), listing_id uuid not null references market.listings(id),
  primary key (user_id, listing_id));

create table market.rfqs (                           -- organization_id = cliente
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  code text not null, subject text not null, requirements jsonb not null, respond_by timestamptz not null,
  status text not null default 'abierta' check (status in ('abierta','respondida','adjudicada','vencida','cancelada')));
create table market.rfq_invitations (                -- organization_id = prestador invitado
  id uuid primary key default uuidv7(), rfq_id uuid not null references market.rfqs(id),
  organization_id uuid not null references core.organizations(id), subject text not null, requirements jsonb not null,
  respond_by timestamptz not null, status text not null default 'enviada' check (status in ('enviada','respondida','declinada')),
  unique (rfq_id, organization_id));
create table market.quotations (
  id uuid primary key default uuidv7(), rfq_invitation_id uuid references market.rfq_invitations(id), code text not null,
  version_no int not null default 1, previous_id uuid references market.quotations(id),
  currency text not null references core.currencies(code), total numeric(18,2) not null, valid_until timestamptz not null,
  terms text not null, status text not null default 'emitida'
    check (status in ('emitida','reemplazada','aceptada','rechazada','vencida')), accepted_by uuid, accepted_at timestamptz);
create table market.quotation_lines (
  id uuid primary key default uuidv7(), quotation_id uuid not null references market.quotations(id),
  line_no int not null, variant_id uuid references market.catalog_variants(id), description text not null,
  charge_basis text not null, quantity numeric(18,4) not null check (quantity > 0), days int,
  unit_price numeric(20,6) not null, line_total numeric(18,2) not null, unique (quotation_id, line_no));

create table market.carts (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  user_id uuid not null references core.users(id),
  currency text not null references core.currencies(code), status text not null default 'activo'
    check (status in ('activo','convertido','descartado')));
create unique index one_active_cart on market.carts (organization_id, user_id, currency) where status = 'activo';
create table market.cart_items (
  id uuid primary key default uuidv7(), cart_id uuid not null references market.carts(id) on delete cascade,
  offer_id uuid references market.offers(id), quotation_id uuid references market.quotations(id),
  quantity numeric(18,4) not null check (quantity > 0), days int, accepted_unit_price numeric(20,6) not null,
  check (num_nonnulls(offer_id, quotation_id) = 1));

create table market.orders (                         -- organization_id = cliente
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  code text not null, currency text not null references core.currencies(code), total numeric(18,2) not null,
  status text not null default 'confirmado' check (status in ('confirmado','en_ejecucion','cumplido','cancelado')),
  confirmed_by uuid not null, confirmed_at timestamptz not null, terms_hash char(64) not null, unique (organization_id, code));
create table market.seller_orders (                  -- organization_id = prestador; contraparte = cliente
  id uuid primary key default uuidv7(), order_id uuid not null references market.orders(id),
  organization_id uuid not null references core.organizations(id), code text not null,
  currency text not null references core.currencies(code), total numeric(18,2) not null,
  status text not null default 'confirmado' check (status in ('confirmado','en_ejecucion','cumplido','cancelado')),
  cancel_reason text, fulfilled_at timestamptz, unique (order_id, organization_id));
create table market.order_items (
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  listing_id uuid references market.listings(id), quotation_line_id uuid references market.quotation_lines(id),
  executor text not null, description text not null, charge_basis text not null, quantity numeric(18,4) not null,
  days int, uom_code text references core.uom(code), unit_price numeric(20,6) not null, line_total numeric(18,2) not null);
create table market.executions (                     -- servicio sin motor propio: lo registra el prestador y lo acepta el cliente
  id uuid primary key default uuidv7(), order_item_id uuid not null references market.order_items(id),
  executed_qty numeric(18,4) not null check (executed_qty > 0), executed_on date not null, amount numeric(18,2) not null check (amount >= 0),
  document_id uuid not null references docs.documents(id), registered_by uuid not null, accepted_by uuid, accepted_at timestamptz,
  status text not null default 'registrada' check (status in ('registrada','aceptada','observada')), remarks text,
  check (status <> 'aceptada' or accepted_by is not null), check (accepted_by is null or accepted_by <> registered_by),
  check (status <> 'observada' or remarks is not null));

create table market.commission_rules (
  id uuid primary key default uuidv7(), name text not null, rate numeric(7,6) not null check (rate between 0 and 1),
  version_no int not null, valid_from date not null, valid_until date, approved_by uuid);
create table market.settlements (
  id uuid primary key default uuidv7(), code text not null, period daterange not null,
  currency text not null references core.currencies(code), gross numeric(18,2) not null, commission numeric(18,2) not null,
  net numeric(18,2) not null check (net = gross - commission), status text not null default 'borrador'
    check (status in ('borrador','revisada','documentada')), prepared_by uuid not null, reviewed_by uuid,
  document_id uuid references docs.documents(id), check (reviewed_by is distinct from prepared_by));
create table market.commissions (                    -- organization_id = prestador; una por factura o nota emitida
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  rule_id uuid not null references market.commission_rules(id), source_kind text not null check (source_kind in ('factura','nota_credito','nota_debito')),
  source_id uuid not null, settlement_id uuid references market.settlements(id), currency text not null references core.currencies(code),
  base_amount numeric(18,2) not null, rate numeric(7,6) not null, amount numeric(18,2) not null,
  status text not null default 'calculada' check (status in ('calculada','liquidada')), unique (source_id),
  check ((source_kind = 'nota_credito') = (base_amount < 0)), check ((status = 'liquidada') = (settlement_id is not null)));
create table market.reviews (                        -- organization_id = empresa del autor
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  author_id uuid not null references core.users(id), rating smallint not null check (rating between 1 and 5), body text,
  status text not null default 'pendiente' check (status in ('pendiente','publicada','rechazada','retirada')),
  moderated_by uuid, unique (author_id, seller_order_id));
create table market.disputes (
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  reason text not null, amount numeric(18,2), status text not null default 'abierta'
    check (status in ('abierta','en_revision','acordada','cerrada')), resolution text);

select core.register_table(t::regclass, 'catalogo') from unnest(array['market.categories','market.commission_rules']) t;
select core.register_table(t::regclass, 'publicable') from unnest(array['market.seller_profiles','market.catalog_items',
  'market.catalog_variants','market.listings','market.listing_categories','market.price_lists','market.offers',
  'market.availability_slots','market.reviews']) t;
select core.register_table(t::regclass, 'propia') from unnest(array['market.seller_verifications','market.rfqs',
  'market.carts','market.cart_items','market.orders','market.settlements']) t;
select core.register_table('market.favorites', 'usuario');
select core.register_table(t::regclass, 'bilateral') from unnest(array['market.rfq_invitations','market.quotations',
  'market.quotation_lines','market.seller_orders','market.order_items','market.executions','market.commissions']) t;
select core.register_table('market.disputes', 'delegada', 'dispute', 'id');   -- al abrirla se concede a plataforma
```

Dos decisiones del modelo evitan filtraciones entre prestadores:

- El pedido principal pertenece solo al cliente. Cada prestador ve su `seller_order` y desconoce cuántos más participan.
- Al invitar a una RFQ se copia el requerimiento en `rfq_invitations`. Ningún invitado ve a los otros.

## Cálculo del precio

| Base de cobro | Fórmula                  | Ejemplo del caso       |
| ------------- | ------------------------ | ---------------------- |
| `unidad`      | cantidad × precio        | 98 × 1,50 = 147,00     |
| `unidad_dia`  | cantidad × días × precio | 98 × 3 × 0,80 = 235,20 |
| `servicio`    | precio fijo              | Transporte: 220,00     |
| `peso`        | kilogramos × precio      | —                      |

El pedido es una **estimación** cuando la cantidad final depende de la recepción. La factura y la comisión usan lo ejecutado. En el caso se contratan 100 pallets y el pedido suma 1.215,00: AGD 390,00, terminal 605,00 y transporte 220,00. Se reciben 98 y lo facturado es 1.207,20.

## Comandos

| Comando                                            | Permiso                     | Reglas                                                                                                 |
| -------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /v1/market/search`                            | Público                     | Texto, categoría, recinto, precio y valoración; solo publicaciones activas                             |
| `POST /v1/market/seller-profile`                   | `market.seller.manage`      | Un perfil por empresa                                                                                  |
| `POST /v1/market/listings`                         | `market.listing.manage`     | Crea en `borrador`                                                                                     |
| `POST /v1/market/listings/{id}/submit`             | `market.listing.manage`     | 422 con la lista de campos que faltan                                                                  |
| `POST /v1/market/listings/{id}/moderate`           | `market.listing.moderate`   | Aprobar, rechazar o suspender, con motivo                                                              |
| `POST /v1/market/listings/{id}/suspend`, `/resume` | `market.listing.manage`     | La propia; no reanuda lo que suspendió un moderador                                                    |
| `POST`, `PATCH /v1/market/categories[/{id}]`       | `market.listing.moderate`   | Modo `platform`; no se elimina una categoría con publicaciones                                         |
| `PUT`, `DELETE /v1/market/favorites/{listingId}`   | Sesión                      | Del usuario, no de la empresa                                                                          |
| `PUT /v1/market/listings/{id}/availability`        | `market.price.manage`       | Franjas y cupo; no baja de lo ya reservado                                                             |
| `POST /v1/market/price-lists/{id}/activate`        | `market.price.manage`       | Reemplaza la anterior; no toca pedidos confirmados                                                     |
| `POST /v1/market/rfqs`                             | `market.rfq.create`         | De 1 a 10 prestadores verificados                                                                      |
| `POST /v1/market/rfq-invitations/{id}/quotations`  | `market.quotation.issue`    | Totales calculados en el servidor; marca la RFQ como `respondida`                                      |
| `POST /v1/market/quotations/{id}/accept`           | `market.quotation.accept`   | 409 si venció o fue reemplazada                                                                        |
| `POST /v1/market/cart/items`                       | `market.cart.manage`        | Otra moneda abre otro carrito                                                                          |
| `POST /v1/market/orders/confirm`                   | `market.order.confirm`      | Idempotente; empresa verificada; 409 `PRICE_CHANGED` con precio anterior y actual                      |
| `POST /v1/market/seller-orders/{id}/cancel`        | `market.order.cancel`       | 409 si la ejecución empezó                                                                             |
| `POST /v1/market/seller-orders/{id}/executions`    | `market.execution.register` | Líneas con ejecutor `externo`; importe calculado en el servidor                                        |
| `POST /v1/market/executions/{id}/accept`           | `market.execution.accept`   | Persona del cliente; también puede observarla con motivo                                               |
| `POST /v1/market/seller-orders/{id}/reviews`       | `market.review.create`      | Subpedido cumplido y una sola reseña por autor                                                         |
| `POST /v1/market/seller-orders/{id}/disputes`      | `market.order.cancel`       | Motivo e importe; en el contexto del prestador crea la disputa y una concesión `revision` a plataforma |
| `POST /v1/market/disputes/{id}/resolve`            | `market.dispute.manage`     | Resolución obligatoria                                                                                 |
| `POST /v1/market/settlements/{id}/review`          | `market.settlement.review`  | Persona distinta de quien la preparó                                                                   |

**Emite:** `market.order.confirmed`, `market.seller_order.cancelled`, `market.listing.suspended`, `market.review.published`, `market.settlement.reviewed`, `market.seller_order.fulfilled`.
**Escucha:** `agd.service.completed`, `tos.service.completed`, `lms.enrollment.completed` para cumplir subpedidos; `erp.invoice.issued` para calcular la comisión.

**Comisión.** Cada factura, nota de crédito o nota de débito emitida genera una línea con el importe que trae el evento. La nota de crédito resta. Así, un almacenaje de seis meses produce seis comisiones y una corrección posterior ajusta el total. La liquidación reúne las líneas `calculada` del período y las pasa a `liquidada`; una nota posterior entra en la liquidación siguiente.

**Servicios sin motor propio.** El transporte, y la terminal hasta E6, no tienen un módulo que informe su ejecución. El prestador la registra con evidencia y una persona del cliente la acepta. El subpedido pasa a `cumplido` cuando todas sus líneas están ejecutadas.

### Confirmar un pedido, paso a paso

1. Busca la clave de idempotencia. Si existe con el mismo contenido, devuelve el pedido anterior.
2. Bloquea el carrito y vuelve a leer precios, vigencias y disponibilidad.
3. Si algo cambió, responde 409 sin crear nada.
4. Crea el pedido. Después, con `withOrganization` para cada prestador, reserva su disponibilidad, numera su subpedido y copia las líneas.
5. Escribe un evento por subpedido y marca el carrito como `convertido`.

## Pantallas

| Ruta                                   | Contenido                                                             |
| -------------------------------------- | --------------------------------------------------------------------- |
| `/`                                    | Buscador, categorías, servicios destacados y acceso por tipo de actor |
| `/buscar`, `/categorias/:slug`         | Filtros laterales, orden y resultados comparables                     |
| `/servicios/:slug`                     | Descripción, base de cobro, requisitos, calculadora, reseñas y RFQ    |
| `/agd/:slug` y demás perfiles públicos | Servicios, habilitaciones verificadas, cobertura y valoración         |
| `/carrito`                             | Agrupado por prestador, con cambios de precio señalados               |
| `/app/compras`                         | RFQ, comparación de cotizaciones, pedidos y seguimiento por subpedido |
| `/app/ventas`                          | Publicaciones, tarifas, RFQ recibidas, subpedidos y liquidaciones     |
| `/app/moderacion`                      | Cola de publicaciones, reseñas y disputas                             |

## Historias

| Código   | Historia                                | Criterio de aceptación                                                             |
| -------- | --------------------------------------- | ---------------------------------------------------------------------------------- |
| CU-010   | Navegar por el inicio                   | Funciona sin sesión, a 360 px y solo con teclado                                   |
| CU-011   | Buscar y filtrar                        | Encuentra con y sin acentos; los filtros quedan en la dirección                    |
| CU-012   | Consultar ficha                         | Muestra base de cobro, moneda y vigencia de la tarifa                              |
| CU-013   | Consultar perfil público                | Nunca expone RIF, expedientes ni datos de contacto personales                      |
| CU-014   | Guardar favoritos                       | Son del usuario, no de la empresa                                                  |
| CU-015   | Dar de alta a un prestador              | Sin empresa verificada no puede enviar publicaciones                               |
| CU-016   | Crear publicación                       | El borrador solo lo ve su empresa                                                  |
| CU-017   | Moderar y publicar oferta               | El rechazo exige motivo y el prestador lo recibe                                   |
| CU-018   | Configurar tarifa y disponibilidad      | Dos listas vigentes no pueden solaparse para la misma variante                     |
| CU-019   | Suspender publicación                   | Desaparece de la búsqueda; los pedidos existentes continúan                        |
| CU-020   | Solicitar cotización                    | Cada invitado recibe solo su copia                                                 |
| CU-021   | Responder y aceptar cotización          | La versión aceptada no puede modificarse                                           |
| CU-022   | Agregar al carrito                      | Dos monedas producen dos carritos                                                  |
| CU-023   | Confirmar pedido con varios prestadores | Dos envíos simultáneos con la misma clave crean un solo pedido (Q07)               |
| CU-024   | Cancelar o modificar pedido             | Modificar equivale a cancelar el subpedido y confirmar otro; no altera el original |
| CU-025   | Dar seguimiento al pedido               | Muestra el estado de pedido, pago, custodia y aduana por separado                  |
| CU-105   | Revalidar tarifa y moneda               | Si cambia el precio entre carrito y confirmación, exige aceptar de nuevo (Q06)     |
| P-MKT-03 | Registrar y aceptar la ejecución        | Sin conformidad del cliente no puede facturarse                                    |
| CU-028   | Calcular comisión y liquidación         | 1.207,20 produce 60,36 de comisión y 1.146,84 netos                                |
| CU-030   | Publicar reseña verificada              | Solo tras cumplirse el subpedido; una por autor                                    |
| P-MKT-01 | Gestionar disputa                       | Mientras está abierta, la liquidación de ese subpedido se detiene                  |
| P-MKT-02 | Mantener categorías                     | No se elimina una categoría con publicaciones                                      |
