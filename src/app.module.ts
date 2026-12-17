import { Module } from '@nestjs/common';
import { AllergiesModule } from './allergies/allergies.module';
import { AttendancesModule } from './attendances/attendances.module';
import { CompaniesModule } from './companies/companies.module';
import { AuthModule } from './auth/auth.module';
import { DiagnosticsModule } from './diagnostics/diagnostics.module';
import { ExamsImageModule } from './exams-image/exams-image.module';
import { OracleModule } from './oracle/oracle.module';
import { SchedulesModule } from './schedules/schedules.module';
import { UsersModule } from './users/users.module';
import { PrescriptionsModule } from './prescriptions/prescriptions.module';
import { PasswordsModule } from './passwords/passwords.module';
import { SchedulesAssistedsModule } from './schedules-assisteds/schedules-assisteds.module';
import { AdminModule } from './admin/admin.module';
import { MedicalRecordsModule } from './medical-records/medical-records.module';
import { LabExamsModule } from './lab-exams/lab-exams.module';
import { PatientSearchModule } from './patient-search/patient-search.module';
import { ShiftsModule } from './shifts/shifts.module';
import { TelemedicineModule } from './telemedicine/telemedicine.module';
import { IntegrationsModule } from './integrations/integrations.module';

@Module({
  imports: [OracleModule, SchedulesModule, AttendancesModule, CompaniesModule, UsersModule, AuthModule, DiagnosticsModule, AllergiesModule, ExamsImageModule, PrescriptionsModule, PasswordsModule, SchedulesAssistedsModule, AdminModule, MedicalRecordsModule, LabExamsModule, ShiftsModule, TelemedicineModule, PatientSearchModule, IntegrationsModule],
  controllers: [],
  providers: [],
})
export class AppModule {}
