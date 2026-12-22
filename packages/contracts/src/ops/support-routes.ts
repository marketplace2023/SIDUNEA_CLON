import { z } from "zod";
import { pageOf } from "../common/page.js";
import { sessionParams } from "../identity/auth.js";
import {
  agent,
  articleDraft,
  articleEdit,
  articleParams,
  articleRecord,
  articleSummary,
  editorialQuery,
  helpQuery,
  messageQuery,
  publicArticle,
  ticket,
  ticketDetail,
  ticketDraft,
  ticketQueue,
  ticketReply,
  ticketUpdate,
} from "./support.js";

const publicAccess = { access: "public" } as const;
const session = { access: "session" } as const;
const staff = { access: "platform", permission: "ops.ticket.manage" } as const;
const editor = { access: "platform", permission: "ops.help.manage" } as const;
const read = {
  method: "get",
  status: 200,
  errors: [400, 401, 403, 404],
} as const;
const write = {
  method: "post",
  status: 201,
  errors: [400, 401, 403, 404, 409, 422],
} as const;
const patch = {
  ...write,
  method: "patch",
  status: 200,
  ifMatch: true,
  errors: [...write.errors, 428],
} as const;

export const supportRoutes = [
  {
    ...session,
    ...read,
    path: "/v1/support/tickets",
    query: ticketQueue,
    response: pageOf(ticket),
  },
  {
    ...session,
    ...write,
    path: "/v1/support/tickets",
    request: ticketDraft,
    response: ticketDetail,
  },
  {
    ...session,
    ...read,
    path: "/v1/support/tickets/{id}",
    params: sessionParams,
    query: messageQuery,
    response: ticketDetail,
  },
  {
    ...session,
    ...write,
    path: "/v1/support/tickets/{id}/messages",
    params: sessionParams,
    request: ticketReply,
    response: ticketDetail,
  },
  {
    ...staff,
    ...patch,
    path: "/v1/support/tickets/{id}",
    params: sessionParams,
    request: ticketUpdate,
    response: ticketDetail,
  },
  {
    ...staff,
    ...read,
    path: "/v1/platform/support/tickets",
    query: ticketQueue,
    response: pageOf(ticket),
  },
  {
    ...staff,
    ...read,
    path: "/v1/platform/support/agents",
    response: z.array(agent),
  },
  {
    ...publicAccess,
    ...read,
    path: "/v1/help-articles",
    query: helpQuery,
    response: pageOf(articleSummary),
  },
  {
    ...publicAccess,
    ...read,
    path: "/v1/help-articles/{slug}",
    params: articleParams,
    response: publicArticle,
  },
  {
    ...editor,
    ...read,
    path: "/v1/platform/help-articles",
    query: editorialQuery,
    response: pageOf(articleRecord),
  },
  {
    ...editor,
    ...write,
    path: "/v1/help-articles",
    request: articleDraft,
    response: articleRecord,
  },
  {
    ...editor,
    ...patch,
    path: "/v1/help-articles/{slug}",
    params: articleParams,
    request: articleEdit,
    response: articleRecord,
  },
] as const;
