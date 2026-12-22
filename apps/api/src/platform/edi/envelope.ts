import { AppError } from "../http/app-error.js";

/** Datos del sobre. Los pone el servicio de mensajes; los codificadores solo los escriben. */
export interface Envelope {
  /** Número de documento, único por emisor. */
  reference: string;
  from: string;
  to: string;
  /** Fecha y hora de Caracas, AAAAMMDDHHMM. */
  at: string;
  replaces: boolean;
}
export function malformed(detail: string): never {
  throw new AppError(422, "MESSAGE_INVALID", detail);
}
/** AAAAMMDDHHMM en Caracas, que no cambia de hora en el año. */
export function stamp(value: string | Date) {
  return new Date(new Date(value).getTime() - 4 * 3_600_000)
    .toISOString()
    .replace(/\D/g, "")
    .slice(0, 12);
}
