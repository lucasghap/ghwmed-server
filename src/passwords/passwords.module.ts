import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { EmailsService } from 'src/emails/emails.service';
import { PrismaService } from 'src/prima.service';
import { PasswordsController } from './passwords.controller';
import { PasswordsService } from './passwords.service';

@Module({
  imports: [AuthModule],
  controllers: [PasswordsController],
  providers: [PasswordsService, EmailsService, PrismaService],
})
export class PasswordsModule {}
