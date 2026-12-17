-- Formato da requisição do documento de prontuário: o POST histórico do
-- relatório do PEP ou um GET na API REST do MV PEP. Integração existente
-- continua no formato histórico.
DO $$
BEGIN
  CREATE TYPE "IntegrationDocumentRequestMode" AS ENUM ('JASPER', 'PEP_API');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

ALTER TABLE "integrations"
  ADD COLUMN IF NOT EXISTS "document_request_mode" "IntegrationDocumentRequestMode" NOT NULL DEFAULT 'JASPER';
