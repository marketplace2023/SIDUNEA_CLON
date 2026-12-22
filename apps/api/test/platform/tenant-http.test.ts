import {
  Controller,
  Get,
  Headers,
  Module,
  UnauthorizedException,
} from "@nestjs/common";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { Database } from "../../src/platform/db/database.js";
import { Public } from "../../src/platform/http/access.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
  testConfig,
} from "../setup/database.js";

@Controller("__test/recintos")
class TestRecintosController {
  constructor(private readonly database: Database) {}

  @Get()
  @Public()
  list(@Headers("x-fixture") fixture: string) {
    const branch =
      fixture === "a" ? branches[0] : fixture === "b" ? branches[1] : undefined;
    if (!branch) throw new UnauthorizedException();
    return this.database.run(
      { mode: "tenant", orgId: branch.org },
      async () => {
        const result = await this.database
          .tx()
          .execute<{ id: string }>(
            sql`select id from core.recintos order by id`,
          );
        return result.rows.map((row) => row.id);
      },
    );
  }
}
@Module({ controllers: [TestRecintosController] })
class TestRecintoModule {}

it("devuelve exactamente los recintos de cada contexto en 60 peticiones HTTP simultáneas", async () => {
  const database = await createTestDatabase();
  await seedBranches(database.adminUrl);
  const app = await createApp(testConfig(database.appUrl), [TestRecintoModule]);
  try {
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        app.inject({
          url: "/v1/__test/recintos",
          headers: { "x-fixture": index % 2 === 0 ? "a" : "b" },
        }),
      ),
    );
    results.forEach((result, index) => {
      expect(result.statusCode).toBe(200);
      expect(result.json()).toEqual(
        (index % 2 === 0 ? branches[0] : branches[1]).recintos,
      );
    });
  } finally {
    await app.close();
    await database.close();
  }
});
