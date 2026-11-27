// Interruptores do módulo 29 (ADR 0047) e do 26c no maintenance. O liga/desliga
// e os pré-requisitos são o mecanismo genérico (features.ts); aqui só o aviso da
// RNDS simulada, que cita só os envios LIGADOS (vacinas e/ou regulação, Q14).
// Nenhum certificado, dose, pedido ou CPF passa pelo maintenance.
export const RNDS_MOCK_KEY = "rnds_mock";
export const RNDS_MOCK_NOTICE =
  "Esta cidade envia as vacinas à RNDS SIMULADA — as doses recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde nem ao Meu SUS Digital (fora de produção).";

// Pelo estado LIGADO (não pelo "utilizável"). Sem o interruptor no catálogo
// (produção) é o mesmo que desligado.
export function rndsMockOn(features: { key: string; enabled: boolean }[]): boolean {
  return features.some((f) => f.key === RNDS_MOCK_KEY && f.enabled);
}

export const RNDS_MOCK_NOTICE_REGULATION =
  "Esta cidade envia a regulação à RNDS SIMULADA — os pedidos recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde (fora de produção).";
export const RNDS_MOCK_NOTICE_BOTH =
  "Esta cidade envia as vacinas e a regulação à RNDS SIMULADA — as doses e os pedidos recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde nem ao Meu SUS Digital (fora de produção).";
export const RNDS_MOCK_NOTICE_IDLE =
  "A RNDS SIMULADA está ligada, mas nenhum envio à RNDS está ligado — nada é enviado (fora de produção).";

// Aviso do simulado pelo estado LIGADO de cada envio (não o utilizável): o
// simulado nunca passa despercebido. Nulo sem rnds_mock ligado.
export function rndsMockNotice(features: { key: string; enabled: boolean }[]): string | null {
  if (!rndsMockOn(features)) return null;
  const on = (key: string) => features.some((f) => f.key === key && f.enabled);
  const vaccines = on("rnds_immunization");
  const regulation = on("rnds_regulation");
  if (vaccines && regulation) return RNDS_MOCK_NOTICE_BOTH;
  if (vaccines) return RNDS_MOCK_NOTICE;
  if (regulation) return RNDS_MOCK_NOTICE_REGULATION;
  return RNDS_MOCK_NOTICE_IDLE;
}
