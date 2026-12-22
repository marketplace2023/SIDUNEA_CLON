import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { createHash } from "node:crypto";
export const hash = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
export function safeCell(s: string) {
  return /^\s*[=+@-]/.test(s) ? "'" + s : s;
}
export const types = {
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export async function render(
  meta: string[],
  columns: string[],
  rows: string[][],
) {
  const sheetRows = [...meta.map((v) => [v]), columns, ...rows].map((row) =>
    row.map(safeCell),
  );
  const csv = Buffer.from(
    "\ufeff" +
      sheetRows
        .map((row) =>
          row.map((s) => '"' + s.replaceAll('"', '""') + '"').join(","),
        )
        .join("\r\n") +
      "\r\n",
  );
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Informe");
  sheet.addRows(sheetRows);
  sheet.columns.forEach((col) => {
    col.width = 40;
  });
  sheet.getRow(meta.length + 1).font = { bold: true };
  const xlsx = Buffer.from(await book.xlsx.writeBuffer());
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 32 });
  const chunks: Buffer[] = [];
  const pdf = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });
  const heading = () => {
    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor("#16344b")
      .text(meta.join("\n"));
    doc.moveDown().font("Helvetica").fontSize(9);
  };
  heading();
  for (const [i, row] of rows.entries()) {
    const text = row.map((v, j) => columns[j] + ": " + v).join("    |    ");
    if (doc.y + doc.heightOfString(text) + 18 > 560) {
      doc.addPage();
      heading();
    }
    doc
      .fillColor("#124568")
      .text(String(i + 1) + ". " + text)
      .moveDown();
  }
  doc.end();
  return { csv, xlsx, pdf: await pdf };
}
