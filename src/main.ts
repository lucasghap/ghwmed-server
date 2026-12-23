import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as dotenv from 'dotenv';
import { join } from 'path';
import { AppModule } from './app.module';

dotenv.config()

const PORT = process.env.PORT

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Hop count of the proxy chain in front of the API; never `true` (spoofable header).
  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY))
  }

  app.enableCors()

  app.useStaticAssets(join(process.cwd(), 'uploads'), {
    prefix: '/uploads/',
  })

  await app.listen(PORT);
}
bootstrap();
