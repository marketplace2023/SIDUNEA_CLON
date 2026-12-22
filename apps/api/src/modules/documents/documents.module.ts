import { type DynamicModule, Module } from "@nestjs/common";
import { DocumentsService } from "./application/documents.service.js";
import { DocumentsController } from "./http/documents.controller.js";
import { OrganizationReviewController } from "./http/organization-review.controller.js";
import { OrganizationVerification } from "./application/organization-verification.js";
import { DocumentGrants } from "./application/document-grants.js";
import { DocumentGrantsController } from "./http/document-grants.controller.js";
import { AuthorizationVerification } from "./application/authorization-verification.js";
import { AuthorizationsController } from "./http/authorizations.controller.js";

@Module({})
export class DocumentsModule {
  static configure(identity: DynamicModule): DynamicModule {
    return {
      module: DocumentsModule,
      imports: [identity],
      controllers: [
        DocumentsController,
        OrganizationReviewController,
        DocumentGrantsController,
        AuthorizationsController,
      ],
      providers: [
        DocumentsService,
        OrganizationVerification,
        DocumentGrants,
        AuthorizationVerification,
      ],
      exports: [DocumentsService],
    };
  }
}
