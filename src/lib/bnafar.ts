// Interruptores do módulo 27b no maintenance (contrato §8, Q6). O liga/desliga
// e os pré-requisitos são o mecanismo genérico (features.ts); aqui só o aviso
// da BNAFAR simulada. Nenhuma credencial nem remessa passa por aqui.
export const BNAFAR_MOCK_KEY = "bnafar_mock";
export const BNAFAR_MOCK_NOTICE =
  "Esta cidade envia à BNAFAR SIMULADA — as remessas recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde (fora de produção).";

// Pelo estado LIGADO (não pelo "utilizável"). Sem o interruptor no catálogo
// (produção) é o mesmo que desligado.
export function bnafarMockOn(features: { key: string; enabled: boolean }[]): boolean {
  return features.some((f) => f.key === BNAFAR_MOCK_KEY && f.enabled);
}

// Rótulos do envio. Os códigos vêm do api; a frase é daqui. Código desconhecido
// aparece cru, nunca vazio. As frases abaixo que o contrato não fixa são PROPOSTAS.
const ENVIRONMENT: Record<string, string> = { production: "produção", homologation: "homologação" }; // proposta
const DOMAIN: Record<string, string> = {
  medication: "medicamentos", // proposta
  vector_control: "endemias e zoonoses", // proposta
  immunobiological: "vacinas", // proposta
};

export const environmentLabel = (code: string): string => ENVIRONMENT[code] ?? code;
export const domainLabel = (code: string): string => DOMAIN[code] ?? code;

export type BnafarAlertCounts = { late: number; rejected: number; lost: number; lastFinishedOn?: string | null };

// As mesmas frases do dashboard (src/lib/bnafar.ts). A cauda "o administrador da
// cidade vê o motivo no dashboard" é PROPOSTA (aqui não há a lista de motivos).
export function alertLines(a: BnafarAlertCounts): string[] {
  const out: string[] = [];
  if (a.late > 0) {
    out.push(a.late === 1
      ? "1 remessa ainda não concluída pela BNAFAR depois das 15:00 do dia seguinte."
      : `${a.late} remessas ainda não concluídas pela BNAFAR depois das 15:00 do dia seguinte.`);
  }
  if (a.rejected > 0) {
    out.push(a.rejected === 1
      ? "1 registro recusado ainda pode ser corrigido e reenviado hoje."
      : `${a.rejected} registros recusados ainda podem ser corrigidos e reenviados hoje.`);
  }
  if (a.lost > 0) {
    out.push(a.lost === 1
      ? "1 registro perdido nos últimos 30 dias — o administrador da cidade vê o motivo no dashboard."
      : `${a.lost} registros perdidos nos últimos 30 dias — o administrador da cidade vê o motivo no dashboard.`);
  }
  return out;
}

// Só a recusa que o api devolve por código; o resto (ex.: "ambiente inválido") já vem em português e aparece cru.
export const BNAFAR_ERRORS: Record<string, string> = {
  environment_not_allowed: "o ambiente de homologação só existe fora de produção", // proposta
};

export function bnafarErrorText(errors: { message: string }[]): string {
  return errors.map((e) => BNAFAR_ERRORS[e.message] ?? e.message).join("; ");
}
