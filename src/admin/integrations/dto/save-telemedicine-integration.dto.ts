export class SaveTelemedicineIntegrationDto {
  url?: string;
  /** Vazio ou ausente mantém a key atual. Nunca é devolvida ao front. */
  api_key?: string;
  status?: string;
  /** off | test | live */
  mode?: string;
  /** CPFs de médicos de teste, separados por vírgula, ponto e vírgula ou quebra de linha */
  test_cpfs?: string;
}

export class TestTelemedicineIntegrationDto {
  url?: string;
  api_key?: string;
}
