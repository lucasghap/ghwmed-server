-- Modo de resposta PROXY: o gdoctor serve o sistema externo por baixo do
-- próprio domínio, para integrações em endereço interno do cliente.
ALTER TYPE "IntegrationResponseMode" ADD VALUE IF NOT EXISTS 'PROXY';
