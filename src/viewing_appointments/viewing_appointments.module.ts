import { Module } from '@nestjs/common';
import { ViewingAppointmentsService } from './viewing_appointments.service.js';
import { ViewingAppointmentsController } from './viewing_appointments.controller.js';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../users/mail.module.js';

@Module({
  imports: [
    AuthModule,
    MailModule
  ],
  controllers: [
    ViewingAppointmentsController,
  ],
  providers: [
    ViewingAppointmentsService,
  ],
})
export class ViewingAppointmentsModule { }
