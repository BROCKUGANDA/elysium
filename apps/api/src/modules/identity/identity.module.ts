import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { AuthController, UsersController } from './identity.controller.js';

@Module({
  controllers: [AuthController, UsersController],
  providers: [AuthService],
  exports: [AuthService],
})
export class IdentityModule {}
