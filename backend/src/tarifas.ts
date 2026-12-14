import type { PlanTenant } from './dominio.js';

export const CUOTA_CLP = { PARTICULAR: 54_990, EMPRESA: 600_000 } as const;
export const CUPO_EQUIPOS_PARTICULAR = 15;
export const CUPO_EQUIPOS_EMPRESA = 100;
export const EQUIPOS_POR_BLOQUE = 50;
export const PRECIO_BLOQUE_EQUIPOS_CLP = 100_000;
// El catálogo admite 10.000 códigos EQ-XXXX por empresa.
export const MAX_BLOQUES_EQUIPOS = 198;

export function bloquesEquipos(plan: PlanTenant, montoClp: number): number {
  if (plan !== 'EMPRESA') return 0;
  const bloques = (montoClp - CUOTA_CLP.EMPRESA) / PRECIO_BLOQUE_EQUIPOS_CLP;
  return Number.isInteger(bloques) && bloques >= 0 && bloques <= MAX_BLOQUES_EQUIPOS ? bloques : 0;
}

export function cupoEquipos(plan: PlanTenant, bloques = 0): number {
  return plan === 'EMPRESA' ? CUPO_EQUIPOS_EMPRESA + bloques * EQUIPOS_POR_BLOQUE : CUPO_EQUIPOS_PARTICULAR;
}
