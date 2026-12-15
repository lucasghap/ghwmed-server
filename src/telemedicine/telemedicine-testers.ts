// Médicos testadores: usam a teleconsulta mesmo com o módulo desligado no admin do Ghealthway.
// Ids separados por vírgula na env GTELE_TESTER_USER_IDS (id do usuário no ghwmed).
export function isTelemedicineTester(userId: string | null | undefined) {
  if (!userId) {
    return false;
  }

  return (process.env.GTELE_TESTER_USER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId);
}
