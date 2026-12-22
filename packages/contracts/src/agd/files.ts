import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
import { fileInput, saved } from "../ops/messages.js";
import { request } from "./release.js";

/** 943: anuncio de lo que viene en camino. */
export const inboundFile = fileInput;
/** 940: orden de despacho. El archivo no identifica a quien retira, así que se indica aparte. */
export const releaseFile = fileInput.extend({
  receiverLogin: request.shape.receiverLogin,
  receiverId: request.shape.receiverId,
  versionId: request.shape.versionId,
});
const create = { method: "post", access: "permission", status: 201 } as const;
const errors = [400, 401, 403, 404, 409, 422] as const;
export const fileRoutes = [
  {
    ...create,
    path: "/v1/agd/inbound-files",
    permission: "agd.inbound.create",
    request: inboundFile,
    response: saved,
    errors,
  },
  {
    ...create,
    path: "/v1/agd/release-files",
    permission: "agd.release.request",
    request: releaseFile,
    response: saved,
    errors,
  },
  {
    ...create,
    path: "/v1/agd/contracts/{id}/inventory-messages",
    permission: "ops.message.read",
    params: sessionParams,
    response: saved,
    errors,
  },
] as const;
