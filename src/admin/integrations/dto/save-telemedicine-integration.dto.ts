export class SaveTelemedicineIntegrationDto {
  url?: string;
  /** Vazio ou ausente mantém a key atual. Nunca é devolvida ao front. */
  api_key?: string;
  status?: string;
}

export class TestTelemedicineIntegrationDto {
  url?: string;
  api_key?: string;
}
