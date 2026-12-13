import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersController } from '../users/users.controller.js';
import { UsersService } from '../users/users.service.js';
import { RedisModule } from './redis.module.js';
import { MailModule } from './mail.module.js';
import { SmsModule } from './sms.module.js';
import { RentalContractModule } from './rental-contract.module.js';


@Module({
  imports: [
    RedisModule,
    MailModule,
    RentalContractModule,
    SmsModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET,
      signOptions: {
        expiresIn: 3600,
      },
    }),
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}