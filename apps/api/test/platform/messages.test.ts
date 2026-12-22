import { expect, it } from "vitest";
import { readTariffFile } from "@repo/contracts/fiscal/tariff";
import { edifact, readEdifact } from "../../src/platform/edi/edifact.js";
import {
  readShippingOrder,
  readStockTransfer,
} from "../../src/modules/messaging/domain/warehouse.js";

const envelope = {
  reference: "0123456789ABCDEF0123456789ABCDEF",
  from: "J-1",
  to: "J-2",
  at: "202601151030",
  replaces: false,
};
const x12 = (set: string, rows: string[]) =>
  [
    "ISA*00*          *00*          *ZZ*J1             *ZZ*J2             *260115*1030*U*00401*000000001*0*P*>",
    `GS*${set === "943" ? "AR" : "OW"}*J1*J2*20260115*1030*1*X*004010`,
    `ST*${set}*0001`,
    ...rows,
    `SE*${rows.length + 2}*0001`,
    "GE*1*1",
    "IEA*1*000000001",
  ].join("~") + "~";

it("conserva los signos reservados de EDIFACT dentro de un dato", () => {
  const text = "¿Peso? 5+5: listo'";
  const sent = edifact(envelope, "CODECO", "95B", [
    ["FTX", "AAA", "", "", [text, "fin:"]],
    ["SEL", "A+"],
  ]);
  const { type, segments } = readEdifact(sent);
  expect(type).toBe("CODECO");
  expect(segments[0]![4]).toEqual([text, "fin:"]);
  expect(segments[1]![1]).toEqual(["A+"]);
});

it("rechaza un intercambio con el conteo alterado o incompleto", () => {
  const sent = edifact(envelope, "CODECO", "95B", [["SEL", "A1"]]);
  expect(() => readEdifact(sent.replace("UNT+3", "UNT+4"))).toThrow();
  expect(() => readEdifact(sent.slice(0, -1))).toThrow();
});

it("lee el aviso 943 y la orden 940, y rechaza los incompletos", () => {
  const advice = [
    "W06*N*ORD-1",
    "N1*SF*Origen",
    "N9*CT*CON-1",
    "G62*17*20260120*W*0830",
    "W04*10*CA",
    "G69*Repuestos",
    "N9*BM*BL-1",
  ];
  expect(readStockTransfer(x12("943", advice))).toMatchObject({
    order: "ORD-1",
    contract: "CON-1",
    expectedAt: "2026-01-20T08:30:00-04:00",
    lines: [{ description: "Repuestos", blReference: "BL-1" }],
  });
  expect(
    () =>
    readStockTransfer(x12("943", advice.filter((row) => !row.startsWith("G69")))), // prettier-ignore
  ).toThrow();
  const order = ["W05*N*SAL-1", "N9*CT*CON-1", "W01*4*CA**LT*CUS-1"];
  expect(readShippingOrder(x12("940", order)).lines[0]!.custody).toBe("CUS-1");
  expect(() =>
    readShippingOrder(x12("940", [...order, "W01*1*CA**LT*CUS-1"])),
  ).toThrow();
});

it("lee el arancel desde CSV y señala cada línea con problemas", () => {
  const good = readTariffFile(
    '\uFEFFcodigo;descripcion;unidad;tarifa\r\n0101.21;"Caballos; de raza";u;5,5 %\r\n0101;Caballos;;\r\n',
  );
  expect(good.errors).toEqual([]);
  expect(good.lines).toMatchObject([
    { code: "010121", description: "Caballos; de raza", unit: "u" },
    { code: "0101" },
  ]);
  expect(Number(good.lines[0]!.rate)).toBe(5.5);
  expect(good.lines[1]!.rate).toBeUndefined();
  const bad = readTariffFile("0101;Uno;;5\n01.01;Otra vez;;5\n0102;;;-1");
  expect(bad.errors).toHaveLength(2);
  expect(bad.errors[0]).toContain("Línea 2");
});
