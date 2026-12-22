import { Module } from "@nestjs/common";
import { MessageService } from "./application/message.service.js";
import { MessageController } from "./http/message.controller.js";
export { MessageService };
export * from "./domain/terminal.js";
export * from "./domain/warehouse.js";
@Module({
  controllers: [MessageController],
  providers: [MessageService],
  exports: [MessageService],
})
export class MessagingModule {}
