import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { DiscoveryService, MetadataScanner, Reflector } from "@nestjs/core";
import { ACCESS } from "./access.js";

@Injectable()
export class RouteAudit implements OnApplicationBootstrap {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onApplicationBootstrap() {
    for (const wrapper of this.discovery.getControllers()) {
      const controller = wrapper.metatype;
      if (!controller) continue;
      for (const name of this.scanner.getAllMethodNames(controller.prototype)) {
        const fn = controller.prototype[name];
        if (
          !Reflect.hasMetadata(PATH_METADATA, fn) ||
          !Reflect.hasMetadata(METHOD_METADATA, fn)
        )
          continue;
        if (!this.reflector.getAllAndOverride(ACCESS, [fn, controller])) {
          throw new Error(
            "Ruta sin política de acceso: " + controller.name + "." + name,
          );
        }
      }
    }
  }
}
