import { z } from "zod";
import { expect, it } from "vitest";
import { ZodPipe } from "../../src/platform/http/zod.pipe.js";

it("devuelve los campos de un cuerpo inválido", () => {
  const pipe = new ZodPipe(z.object({ nombre: z.string().min(1) }));
  expect(() => pipe.transform({ nombre: 4 })).toThrow(
    expect.objectContaining({
      status: 400,
      code: "VALIDATION",
      errors: [expect.objectContaining({ path: "nombre" })],
    }),
  );
});
