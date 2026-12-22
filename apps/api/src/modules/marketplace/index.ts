import { Module, type DynamicModule } from "@nestjs/common";
import { CatalogQueryService } from "./application/catalog-query.service.js";
import { ListingService } from "./application/listing.service.js";
import { FavoritesService } from "./application/favorites.service.js";
import { TermsService } from "./application/terms.service.js";
import { MarketplaceController } from "./http/marketplace.controller.js";
import { PurchasingController } from "./http/purchasing.controller.js";
import { QuotationService } from "./application/quotation.service.js";
import { ShoppingCartService } from "./application/cart.service.js";
import { OrderService } from "./application/order.service.js";
import { DepositOrderSource } from "./application/deposit-order-source.js";

export { DepositOrderSource } from "./application/deposit-order-source.js";

@Module({
  controllers: [MarketplaceController, PurchasingController],
  providers: [
    CatalogQueryService,
    ListingService,
    FavoritesService,
    TermsService,
    QuotationService,
    ShoppingCartService,
    OrderService,
    DepositOrderSource,
  ],
  exports: [DepositOrderSource],
})
export class MarketplaceModule {
  static configure(identity: DynamicModule): DynamicModule {
    return { module: MarketplaceModule, imports: [identity] };
  }
}

export { marketDashboard } from "./dashboard.js";
