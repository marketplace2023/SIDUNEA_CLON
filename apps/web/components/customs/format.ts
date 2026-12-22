export const amount = (value: string) =>
  Number(value).toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const moment = (value: string) =>
  new Date(value).toLocaleString("es-VE", {
    timeZone: "America/Caracas",
    dateStyle: "short",
    timeStyle: "short",
  });
export const day = (value: string) =>
  value.slice(0, 10).split("-").reverse().join("/");
