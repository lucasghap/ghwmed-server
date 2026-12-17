/**
 * Código do documento clínico no endereço da integração.
 *
 * `<cd_documento>` é o nome usado nas outras integrações daqui;
 * `{cd_documento_clinico}` é como o MV documenta os endpoints da API do PEP, e
 * é assim que o endereço costuma ser copiado de lá. Os dois valem.
 */
const DOCUMENT_PLACEHOLDER = /[<{]\s*cd_documento(_clinico)?\s*[>}]/gi

export function buildDocumentUrl(url: string, documentId: number) {
  return url.replace(
    DOCUMENT_PLACEHOLDER,
    encodeURIComponent(String(documentId)),
  )
}
