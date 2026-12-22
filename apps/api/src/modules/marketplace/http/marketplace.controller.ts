import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import type { z } from "zod";
import {
  availabilityReplace,
  categoryBody,
  listingBody,
  manageQuery,
  moderateBody,
  searchQuery,
  sellerBody,
  slugParams,
  tariffBody,
} from "@repo/contracts/market/catalog";
import { sessionParams } from "@repo/contracts/identity/auth";
import { reasonBody } from "@repo/contracts/identity/members";
import {
  PlatformMode,
  Public,
  Requires,
  SessionOnly,
} from "../../../platform/http/access.js";
import { ifMatch } from "../../../platform/http/if-match.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { CatalogQueryService } from "../application/catalog-query.service.js";
import { FavoritesService } from "../application/favorites.service.js";
import { ListingService } from "../application/listing.service.js";
import { TermsService } from "../application/terms.service.js";

type Output<S extends z.ZodType> = z.output<S>;
type Id = Output<typeof sessionParams>;
type Slug = Output<typeof slugParams>;
const listingsPermission = "market.listing.manage";
const moderatorPermission = "market.listing.moderate";
const pricesPermission = "market.price.manage";

@Controller("market")
export class MarketplaceController {
  constructor(
    private readonly catalog: CatalogQueryService,
    private readonly listings: ListingService,
    private readonly terms: TermsService,
    private readonly favorites: FavoritesService,
  ) {}

  @Public()
  @Get("search")
  search(@Query(new ZodPipe(searchQuery)) query: Output<typeof searchQuery>) {
    return this.catalog.search(query);
  }

  @Public()
  @Get("services/:slug")
  service(@Param(new ZodPipe(slugParams)) { slug }: Slug) {
    return this.catalog.detail(slug);
  }

  @Public()
  @Get("sellers/:slug")
  seller(@Param(new ZodPipe(slugParams)) { slug }: Slug) {
    return this.catalog.seller(slug);
  }

  @Public()
  @Get("categories")
  categories() {
    return this.catalog.categories();
  }

  @PlatformMode(moderatorPermission)
  @Post("categories")
  createCategory(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(categoryBody)) data: Output<typeof categoryBody>,
  ) {
    return this.listings.category(ctx, data);
  }

  @PlatformMode(moderatorPermission)
  @Patch("categories/:id")
  updateCategory(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(categoryBody)) data: Output<typeof categoryBody>,
  ) {
    return this.listings.category(ctx, data, id, ifMatch(tag));
  }

  @SessionOnly()
  @Get("seller-profile")
  async ownProfile(@CurrentSession() ctx: SessionContext) {
    return { profile: await this.listings.ownProfile(ctx) };
  }

  @Requires("market.seller.manage")
  @Post("seller-profile")
  createProfile(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(sellerBody)) body: Output<typeof sellerBody>,
  ) {
    return this.listings.profile(ctx, body);
  }

  @Requires("market.seller.manage")
  @Patch("seller-profile")
  updateProfile(
    @CurrentSession() ctx: SessionContext,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(sellerBody)) body: Output<typeof sellerBody>,
  ) {
    return this.listings.profile(ctx, body, ifMatch(tag));
  }

  @Requires(listingsPermission)
  @Get("listings")
  manage(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(manageQuery)) query: Output<typeof manageQuery>,
  ) {
    return this.catalog.manage(ctx, query);
  }

  @Requires(listingsPermission)
  @Post("listings")
  create(
    @CurrentSession() ctx: SessionContext,
    @Body(new ZodPipe(listingBody)) body: Output<typeof listingBody>,
  ) {
    return this.listings.draft(ctx, body);
  }

  @Requires(listingsPermission)
  @Patch("listings/:id")
  update(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(listingBody)) body: Output<typeof listingBody>,
  ) {
    return this.listings.draft(ctx, body, id, ifMatch(tag));
  }

  @Requires(listingsPermission)
  @Post("listings/:id/submit")
  @HttpCode(200)
  submit(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.listings.submit(ctx, id, ifMatch(tag));
  }

  @PlatformMode(moderatorPermission)
  @Get("moderation")
  queue(
    @CurrentSession() ctx: SessionContext,
    @Query(new ZodPipe(manageQuery)) query: Output<typeof manageQuery>,
  ) {
    return this.catalog.manage(ctx, query, true);
  }

  @PlatformMode(moderatorPermission)
  @Post("listings/:id/moderate")
  @HttpCode(200)
  moderate(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(moderateBody)) body: Output<typeof moderateBody>,
  ) {
    return this.listings.moderate(ctx, id, ifMatch(tag), body);
  }

  @Requires(listingsPermission)
  @Post("listings/:id/suspend")
  @HttpCode(200)
  suspend(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(reasonBody)) { reason }: Output<typeof reasonBody>,
  ) {
    return this.listings.changeVisibility(
      ctx,
      id,
      ifMatch(tag),
      "suspend",
      reason,
    );
  }

  @Requires(listingsPermission)
  @Post("listings/:id/resume")
  @HttpCode(200)
  resume(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.listings.changeVisibility(ctx, id, ifMatch(tag), "resume");
  }

  @Requires(pricesPermission)
  @Post("listings/:id/price-lists")
  newPrice(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(tariffBody)) body: Output<typeof tariffBody>,
  ) {
    return this.terms.addTariff(ctx, id, ifMatch(tag), body);
  }

  @Requires(pricesPermission)
  @Post("price-lists/:id/activate")
  @HttpCode(200)
  activatePrice(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
  ) {
    return this.terms.activate(ctx, id, ifMatch(tag));
  }

  @Requires(pricesPermission)
  @Get("listings/:id/availability")
  availability(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
  ) {
    return this.terms.slots(ctx, id);
  }

  @Requires(pricesPermission)
  @Put("listings/:id/availability")
  saveAvailability(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: Id,
    @Headers("if-match") tag: string | undefined,
    @Body(new ZodPipe(availabilityReplace))
    body: Output<typeof availabilityReplace>,
  ) {
    return this.terms.replaceSlots(ctx, id, ifMatch(tag), body);
  }

  @SessionOnly()
  @Get("favorites")
  saved(@CurrentSession() ctx: SessionContext) {
    return this.favorites.list(ctx);
  }

  @SessionOnly()
  @Put("favorites/:slug")
  @HttpCode(204)
  saveFavorite(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(slugParams)) { slug }: Slug,
  ) {
    return this.favorites.save(ctx, slug);
  }

  @SessionOnly()
  @Delete("favorites/:slug")
  @HttpCode(204)
  removeFavorite(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(slugParams)) { slug }: Slug,
  ) {
    return this.favorites.remove(ctx, slug);
  }
}
