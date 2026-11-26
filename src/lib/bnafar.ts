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
