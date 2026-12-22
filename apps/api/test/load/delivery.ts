import { writeFile } from "node:fs/promises";
import type { Client } from "pg";
import { expect } from "vitest";
import type { createApp } from "../../src/create-app.js";
import { seedSession, seedWarehouse } from "./fixture.js";

const profiles = {
  smoke: { orders: 6, dispatchers: 2, observers: 6, backgroundDepots: 1 },
  design: { orders: 60, dispatchers: 20, observers: 180, backgroundDepots: 49 },
} as const;

type Headers = Record<string, string>;
type Sample = { elapsed: number; error?: string };

function summarize(samples: Sample[]) {
  const percentile = (population: Sample[], q: number) => {
    const times = population
      .map(({ elapsed }) => elapsed)
      .sort((a, b) => a - b);
    const value = times[Math.ceil(q * times.length) - 1];
    return value === undefined ? null : Number(value.toFixed(1));
  };
  const errors: Record<string, number> = {};
  const successful = samples.filter((sample) => !sample.error);
  for (const { error } of samples) {
    if (error) errors[error] = (errors[error] ?? 0) + 1;
  }
  return {
    requests: samples.length,
    success: successful.length,
    failures: samples.length - successful.length,
    errors,
    p50Ms: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95),
    p99Ms: percentile(samples, 0.99),
    successfulP95Ms: percentile(successful, 0.95),
  };
}

type Options = {
  app: Awaited<ReturnType<typeof createApp>>;
  admin: Client;
  org: string;
  site: string;
  contract: string;
  receiverId: string;
  prepareOrder: () => Promise<string>;
};

export async function runDeliveryLoad({
  app,
  admin,
  org,
  site,
  contract,
  receiverId,
  prepareOrder,
}: Options) {
  const profile = process.env.AGD_LOAD_PROFILE ?? "smoke";
  if (profile !== "smoke" && profile !== "design")
    throw new Error("AGD_LOAD_PROFILE debe ser smoke o design");
  const plan = profiles[profile];
  const orders: string[] = [];
  for (let i = 0; i < plan.orders; i++) orders.push(await prepareOrder());

  const dispatchers = [];
  for (let i = 0; i < plan.dispatchers; i++) {
    dispatchers.push(await seedSession(admin, org, site, i, "agd_despacho"));
  }
  const depots = [];
  for (let i = 0; i < plan.backgroundDepots; i++) {
    depots.push(
      await seedWarehouse(
        admin,
        i,
        Math.ceil(plan.observers / plan.backgroundDepots),
      ),
    );
  }
  const observers = [];
  for (let i = 0; i < plan.observers; i++) {
    const depot = depots[i % depots.length]!;
    observers.push({
      headers: await seedSession(
        admin,
        depot.org,
        depot.site,
        plan.dispatchers + i,
      ),
      unit: depot.units[Math.floor(i / depots.length)]!,
      location: depot.location,
    });
  }

  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  async function request(
    path: string,
    headers: Headers,
    expected: number,
    payload?: object,
    accept?: (data: { id?: string; status?: string }) => boolean,
  ): Promise<Sample> {
    const start = performance.now();
    let error: string | undefined;
    try {
      const response = await fetch(base + "/v1/" + path, {
        method: payload === undefined ? "GET" : "POST",
        headers:
          payload === undefined
            ? headers
            : {
                ...headers,
                "content-type": "application/json",
              },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json();
      if (response.status !== expected) {
        error = [response.status, data.code].filter(Boolean).join(" ");
      } else if (accept && !accept(data)) {
        error = "UNEXPECTED_RESPONSE";
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.name : "request failed";
    }
    return { elapsed: performance.now() - start, error };
  }

  const deliver = (id: string, headers: Headers) =>
    request(
      "agd/release-orders/" + id + "/deliver",
      headers,
      201,
      { receiverId },
      (data) => data.id === id && data.status === "entregada",
    );
  const operations = {
    stock: [] as Sample[],
    documents: [] as Sample[],
    putaway: [] as Sample[],
  };
  const orderedResults = new Map<string, Sample>();
  const repeats: Sample[] = [];
  let generating = true;
  const start = performance.now();
  const traffic = observers.map(async ({ headers, unit, location }, index) => {
    // Mix reads with one real inventory write per selected observer.
    if (index % 4 === 0) {
      operations.putaway.push(
        await request(
          "wms/handling-units/" + unit + "/putaway",
          { ...headers, "if-match": '"1"' },
          200,
          { locationId: location },
        ),
      );
    }
    while (generating) {
      operations.stock.push(
        await request("wms/handling-units?limit=25", headers, 200),
      );
      if (!generating) break;
      operations.documents.push(
        await request("documents?limit=25", headers, 200),
      );
    }
  });

  let seconds: number;
  try {
    await Promise.all(
      dispatchers.map(async (headers, index) => {
        for (let i = index; i < orders.length; i += dispatchers.length) {
          const id = orders[i]!;
          orderedResults.set(id, await deliver(id, headers));
        }
      }),
    );
    seconds = (performance.now() - start) / 1000;
    const delivered = orders.find(
      (id) => orderedResults.get(id)?.error === undefined,
    );
    if (delivered) {
      repeats.push(
        ...(await Promise.all([
          deliver(delivered, dispatchers[0]!),
          deliver(delivered, dispatchers[1]!),
        ])),
      );
    }
  } finally {
    generating = false;
    await Promise.all(traffic);
  }

  const {
    rows: [persisted],
  } = await admin.query(
    `with target as (
      select id,status from agd.release_orders where id=any($1::uuid[])
    ), authorizations as (
      select a.id from agd.release_authorizations a join target t on t.id=a.release_order_id
    ), acts as (
      select a.* from agd.delivery_acts a join target t on t.id=a.release_order_id
    ), movements as (
      select m.* from wms.stock_moves m join authorizations a on a.id=m.source_id
      where m.source_type='salida' and m.kind='salida'
    ), usages as (
      select u.* from customs.exit_pass_usages u
      join agd.release_lines l on l.id=u.release_line_id
      join target t on t.id=l.release_order_id where u.reversed_at is null
    )
    select (select count(*)::int from target where status='entregada') delivered,
      (select count(*)::int from acts) acts,
      (select count(*)::int from agd.gate_passes p join target t on t.id=p.release_order_id) passes,
      (select count(*)::int from agd.gate_passes p join target t on t.id=p.release_order_id where p.status='emitido') passes_issued,
      (select count(*)::int from movements) movements,
      (select -coalesce(sum(delta),0)::int from movements) pallets,
      (select count(*)::int from wms.reservations r join authorizations a on a.id=r.source_id
       where r.source_type='salida' and r.status='consumida') reservations,
      (select count(*)::int from wms.reservations r join authorizations a on a.id=r.source_id
       where r.source_type='salida' and r.status='activa') pending_reservations,
      (select count(*)::int from usages) exit_pass_usages,
      (select coalesce(sum(quantity),0)::int from usages) exit_pass_pallets,
      (select count(*)::int from agd.eligibility_checks c join acts a on a.release_order_id=c.release_order_id
       and a.final_round=c.round where c.trigger='entrega' and c.result in ('cumple','no_aplica')) accepted_checks,
      (select count(*)::int from ops.outbox_events e join target t on t.id=e.aggregate_id where e.name='agd.release.delivered') events,
      (select sum(received_qty+adjusted_qty-released_qty)::int from agd.custody_records where contract_id=$2) balance,
      (select sum(h.quantity)::int from wms.handling_units h join agd.custody_records k on k.lot_id=h.lot_id where k.contract_id=$2) stock_balance`,
    [orders, contract],
  );

  const delivery = summarize([...orderedResults.values()]);
  const report = {
    at: new Date().toISOString(),
    profile,
    seconds,
    activeDepots: plan.backgroundDepots + 1,
    sessions: dispatchers.length + observers.length,
    dispatcherSessions: dispatchers.length,
    observerSessions: observers.length,
    delivery: { ...delivery, thresholdMs: 2000 },
    replays: summarize(repeats),
    background: {
      stock: summarize(operations.stock),
      documents: summarize(operations.documents),
      putaway: summarize(operations.putaway),
    },
    persisted,
  };
  const json = JSON.stringify(report, null, 2);
  console.log(json);
  if (process.env.AGD_LOAD_REPORT)
    await writeFile(process.env.AGD_LOAD_REPORT, json + "\n", { flag: "wx" });

  // Check conservation even if some requests failed under pressure.
  const completed = persisted.delivered as number;
  expect(persisted).toEqual({
    delivered: completed,
    acts: completed,
    passes: completed,
    passes_issued: completed,
    movements: completed,
    pallets: completed,
    reservations: completed,
    pending_reservations: plan.orders - completed,
    exit_pass_usages: completed,
    exit_pass_pallets: completed,
    accepted_checks: completed * 8,
    events: completed,
    balance: 98 - completed,
    stock_balance: 98 - completed,
  });
  expect(completed).toBe(delivery.success);
  expect(delivery.errors).toEqual({});
  expect(completed).toBe(plan.orders);
  expect(repeats.map(({ error }) => error)).toEqual([undefined, undefined]);
  expect(report.delivery.p95Ms).toBeLessThan(report.delivery.thresholdMs);
}
