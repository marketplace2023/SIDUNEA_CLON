import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import type { z } from "zod";
import { sessionParams } from "@repo/contracts/identity/auth";
import { reasonBody } from "@repo/contracts/identity/members";
import {
  cartItemBody,
  confirmBody,
  priceUpdate,
  purchaseList,
  quotationBody,
  rfqBody,
} from "@repo/contracts/market/purchasing";
import { Requires } from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { ShoppingCartService } from "../application/cart.service.js";
import { OrderService } from "../application/order.service.js";
import { QuotationService } from "../application/quotation.service.js";

type Input<S extends z.ZodType> = z.output<S>;
type Id = Input<typeof sessionParams>;
const buyer = "market.rfq.create";
const seller = "market.quotation.issue";
const canCart = "market.cart.manage";
const canReadOrders = "market.order.read";

@Controller("market")
export class PurchasingController {
  constructor(
    private readonly quotes: QuotationService,
    private readonly cart: ShoppingCartService,
    private readonly orders: OrderService,
  ) {}

  @Get("quote-suppliers")
  @Requires(buyer)
  suppliers(@CurrentSession() ctx: SessionContext) {
    return this.quotes.suppliers(ctx);
  }

  @Get("rfqs")
  @Requires(buyer)
  buyerQueue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(purchaseList)) query: Input<typeof purchaseList>,
  ) {
    return this.quotes.listBuyer(ctx, query);
  }

  @Post("rfqs")
  @Requires(buyer)
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(rfqBody)) body: Input<typeof rfqBody>,
  ) {
    return this.quotes.create(ctx, body);
  }

  @Get("rfqs/:id")
  @Requires(buyer)
  buyerDetail(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
  ) {
    return this.quotes.buyerDetail(ctx, id);
  }

  @Post("rfqs/:id/cancel")
  @Requires(buyer)
  @HttpCode(200)
  abandon(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") version: string | undefined,
  ) {
    return this.quotes.cancel(ctx, id, ifMatch(version));
  }

  @Get("rfq-invitations")
  @Requires(seller)
  sellerQueue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(purchaseList)) query: Input<typeof purchaseList>,
  ) {
    return this.quotes.listSeller(ctx, query);
  }

  @Get("rfq-invitations/:id")
  @Requires(seller)
  invitation(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
  ) {
    return this.quotes.sellerDetail(ctx, id);
  }

  @Post("rfq-invitations/:id/quotations")
  @Requires(seller)
  issue(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(quotationBody)) body: Input<typeof quotationBody>,
  ) {
    return this.quotes.issue(ctx, id, ifMatch(version), body);
  }

  @Post("quotations/:id/accept")
  @Requires("market.quotation.accept")
  @HttpCode(200)
  accept(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") version: string | undefined,
  ) {
    return this.quotes.accept(ctx, id, ifMatch(version));
  }

  @Get("cart")
  @Requires(canCart)
  carts(@CurrentSession() ctx: SessionContext) {
    return this.cart.list(ctx);
  }

  @Post("cart/items")
  @Requires(canCart)
  add(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(cartItemBody)) body: Input<typeof cartItemBody>,
  ) {
    return this.cart.add(ctx, body);
  }

  @Put("cart/items/:id")
  @Requires(canCart)
  changeItem(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(priceUpdate)) body: Input<typeof priceUpdate>,
  ) {
    return this.cart.reprice(ctx, id, ifMatch(version), body);
  }

  @Delete("cart/items/:id")
  @Requires(canCart)
  removeItem(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") version: string | undefined,
  ) {
    return this.cart.remove(ctx, id, ifMatch(version));
  }

  @Post("orders/confirm")
  @Requires("market.order.confirm")
  confirm(
    @CurrentSession() ctx: SessionContext,
    @Headers("idempotency-key") key: string | undefined,
    @Body(new ZodPipe(confirmBody)) body: Input<typeof confirmBody>,
  ) {
    return this.orders.confirm(ctx, body, key);
  }

  @Get("orders")
  @Requires(canReadOrders)
  buyerOrders(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(purchaseList)) query: Input<typeof purchaseList>,
  ) {
    return this.orders.buyerList(ctx, query);
  }

  @Get("orders/:id")
  @Requires(canReadOrders)
  order(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
  ) {
    return this.orders.buyerDetail(ctx, id);
  }

  @Get("seller-orders")
  @Requires(canReadOrders)
  sellerOrders(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(purchaseList)) query: Input<typeof purchaseList>,
  ) {
    return this.orders.sellerList(ctx, query);
  }

  @Get("seller-orders/:id")
  @Requires(canReadOrders)
  suborder(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
  ) {
    return this.orders.sellerDetail(ctx, id);
  }

  @Post("seller-orders/:id/cancel")
  @Requires("market.order.cancel")
  @HttpCode(200)
  cancelOrder(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") version: string | undefined,
    @Body(new ZodPipe(reasonBody)) body: Input<typeof reasonBody>,
  ) {
    return this.orders.cancel(ctx, id, ifMatch(version), body.reason);
  }
}
