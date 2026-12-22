import { expect, it } from "vitest";
import ExcelJS from "exceljs";
import { render } from "../../src/modules/audit-support/application/report-files.js";
it("neutraliza fórmulas en CSV y XLSX sin alterar el origen", async () => {
  const cells = ["=1+1", "+1", "-1", "@test", "  =2", "texto,con comas"];
  const { csv, xlsx } = await render(
    ["Prueba"],
    ["Valor"],
    cells.map((c) => [c]),
  );
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(xlsx);
  for (const [i, c] of cells.entries()) {
    const value = i < 5 ? "'" + c : c;
    expect(csv.toString()).toContain('"' + value + '"');
    expect(book.worksheets[0]!.getCell("A" + (i + 3)).value).toBe(value);
  }
});
