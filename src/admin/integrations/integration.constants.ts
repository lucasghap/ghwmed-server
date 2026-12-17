import {
  IntegrationDocumentRequestMode,
  IntegrationResponseMode,
  IntegrationType,
} from '@prisma/client'

export const INTEGRATION_TYPES = [
  IntegrationType.IMAGE_EXAM,
  IntegrationType.LAB_EXAM,
  IntegrationType.MEDICAL_RECORD_DOCUMENT,
  IntegrationType.ERP,
] as const

export const INTEGRATION_RESPONSE_MODES = [
  IntegrationResponseMode.OPEN_URL,
  IntegrationResponseMode.BASE64,
  IntegrationResponseMode.BUFFER,
  IntegrationResponseMode.PROXY,
] as const

export const INTEGRATION_PROVIDERS = [
  'custom',
  'ghap-flow',
  'pacs',
] as const

export const INTEGRATION_DOCUMENT_REQUEST_MODES = [
  IntegrationDocumentRequestMode.JASPER,
  IntegrationDocumentRequestMode.PEP_API,
] as const
