import { USER_ROLES } from 'src/auth/roles';

// Papéis que podem usar a teleconsulta. Hoje só existe DOCTOR como papel clínico;
// quando a equipe multi ganhar um papel próprio, ele entra aqui.
export const CLINICAL_ROLES = [USER_ROLES.DOCTOR];
