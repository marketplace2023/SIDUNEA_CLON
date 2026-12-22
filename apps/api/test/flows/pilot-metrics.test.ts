import { it, expect } from "vitest";
import { measure } from "../../src/modules/audit-support/application/pilot-metrics.js";
it("distingue cobertura, críticos y conformidad y enumera los hechos ausentes", () => {
  const metrics = measure(
    {
      documents: Array.from({ length: 12 }, (_, i) => ({
        operation: "EXP-01",
        code: "DOC-" + i,
        critical: i >= 10,
        covered: i < 11,
        conforming: i < 9,
        detail: "",
      })),
      events: [
        { operation: "R1", code: "llegada", ok: false, detail: "Sin autor" },
      ],
      lines: [
        {
          id: "a",
          reference: "L1",
          alerts: ["faltante", "dano"],
          detail: "",
          unexplained: true,
        },
      ],
      exits: [
        { operation: "S1", ok: false, detail: "Falta acta y autorización" },
      ],
    },
    [{ id: "a", real: ["dano", "peso"] }],
  );
  expect(metrics.map((m) => m.value)).toEqual([91.67, 50, 75, 0, 50, 50, 1, 1]);
  expect(metrics[3]!.exceptions).toEqual(["R1 · llegada"]);
  expect(metrics[4]!.exceptions).toEqual(["L1 · peso"]);
  expect(metrics[5]!.exceptions).toEqual(["L1 · faltante"]);
  expect(metrics[6]!.met).toBe(false);
});
it("no interpreta una muestra vacía como cumplimiento", () => {
  const sample = { documents: [], events: [], lines: [], exits: [] };
  expect(
    measure(sample, []).every((m) => m.value === null && m.met === null),
  ).toBe(true);
  expect(() => measure(sample, [{ id: "fuera", real: [] }])).toThrow();
});
