import { type DynamicModule, Module } from "@nestjs/common";
import type { ApiConfig } from "../../platform/config.js";
import { SESSION_READER } from "../../platform/http/session-reader.js";
import { IdentityService, MFA_KEY } from "./application/identity.service.js";
import { AUTH_SECURE_COOKIES, AuthController } from "./http/auth.controller.js";
import { UserRepository } from "./infrastructure/user.repository.js";
import { SessionRepository } from "./infrastructure/session.repository.js";
import { LoginAttemptRepository } from "./infrastructure/login-attempt.repository.js";
import { MfaRepository } from "./infrastructure/mfa.repository.js";
import { OrganizationService } from "./application/organization.service.js";
import { MembershipService } from "./application/membership.service.js";
import { CatalogService } from "./application/catalog.service.js";
import { OrganizationReviewService } from "./application/organization-review.service.js";
import { AuthorizationRecords } from "./application/authorization-records.js";
import { RecoveryService } from "./application/recovery.service.js";
import { RecoveryController } from "./http/recovery.controller.js";
import { SequenceService } from "./application/sequence.service.js";
import { OrganizationsController } from "./http/organizations.controller.js";
import { MembersController } from "./http/members.controller.js";
import { CatalogsController } from "./http/catalogs.controller.js";

@Module({})
export class IdentityModule {
  static configure(config: ApiConfig): DynamicModule {
    return {
      module: IdentityModule,
      controllers: [
        AuthController,
        OrganizationsController,
        MembersController,
        CatalogsController,
        RecoveryController,
      ],
      providers: [
        IdentityService,
        UserRepository,
        SessionRepository,
        LoginAttemptRepository,
        MfaRepository,
        OrganizationService,
        MembershipService,
        CatalogService,
        SequenceService,
        OrganizationReviewService,
        AuthorizationRecords,
        RecoveryService,
        {
          provide: MFA_KEY,
          useValue: Buffer.from(config.MFA_ENCRYPTION_KEY, "base64"),
        },
        { provide: AUTH_SECURE_COOKIES, useValue: config.COOKIE_SECURE },
        { provide: SESSION_READER, useExisting: IdentityService },
      ],
      exports: [
        SESSION_READER,
        SequenceService,
        OrganizationReviewService,
        AuthorizationRecords,
      ],
    };
  }
}
