import { Injectable, type OnModuleInit } from "@nestjs/common";
import { EventRegistry } from "../../../platform/events/registry.js";
import { ReleaseService } from "./release.service.js";
@Injectable()
export class ReleaseEvents implements OnModuleInit {
  constructor(
    private readonly registry: EventRegistry,
    private readonly releases: ReleaseService,
  ) {}
  onModuleInit() {
    for (const name of [
      "customs.hold.placed",
      "customs.hold.lifted",
      "customs.evidence.reviewed",
      "docs.evidence.expired",
      "docs.evidence.revoked",
      "customs.exit.issued",
      "customs.payment.reviewed",
      "customs.case.observed",
      "wms.stock.quarantined",
      "wms.stock.quarantine_resolved",
      "wms.adjustment.approved",
      "agd.pledge.released",
    ])
      this.registry.add({
        name,
        version: 1,
        code: "agd.release",
        receive: (event) =>
          this.releases.refresh(
            true,
            name.startsWith("docs.") ? undefined : event.organizationId,
          ),
      });
  }
}
