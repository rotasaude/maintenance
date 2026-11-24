// Rótulos dos papéis da cidade (Membership::ROLES no api), os do dashboard
// (INVITE_ROLES em apps/dashboard/src/lib/team.ts), menos o código no viewer. Papel desconhecido (api mais
// novo que a tela) aparece cru, nunca vazio.
export const ROLE_LABELS: Record<string, string> = {
  viewer: "Leitura",
  analyst: "Análise",
  protocol_author: "Autor de protocolo",
  protocol_publisher: "Publicador de protocolo",
  protocol_reviewer: "Revisor de protocolo",
  citizen_verifier: "Atendente",
  health_professional: "Profissional de saúde",
  campaign_manager: "Gestor de campanhas",
  exam_regulator: "Regulador de exames",
  exam_provider: "Prestador de exames",
  lab_staff: "Equipe do laboratório",
  lab_releaser: "Liberador de laudos",
  billing_clerk: "Faturista",
  surveillance: "Vigilância epidemiológica",
  care_regulator: "Regulador de encaminhamentos",
  pharmacist: "Farmacêutico",
  pharmacy_assistant: "Auxiliar de farmácia",
  stock_keeper: "Almoxarife",
  transport_dispatcher: "Central de transporte",
  driver: "Motorista",
  tfd_committee: "Comissão de TFD",
  psychosocial_staff: "Equipe do CAPS",
  psychosocial_lead: "Coordenação do CAPS",
  ombudsman: "Ouvidor",
  ombudsman_staff: "Equipe da ouvidoria",
  ombudsman_responder: "Ponto de resposta da ouvidoria",
  municipal_admin: "Administrador municipal",
  // Módulos 35a/35b (ADR 0054).
  endemic_coordinator: "Coordenação de vigilância ambiental",
  vector_lab: "Laboratório de entomologia",
  zoonoses_team: "Equipe de zoonoses"
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}
