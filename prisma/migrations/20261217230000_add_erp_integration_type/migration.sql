-- GHAP Flow como integração própria: guarda a URL da API e o token usados
-- para baixar documentos e laudos que exigem autenticação no MV.
ALTER TYPE "IntegrationType" ADD VALUE IF NOT EXISTS 'ERP';
