import type { Tone } from "../theme/tokens";

// Regras de exibição da aba Funcionalidades (módulo 16, ADR 0028; contratos
// §2 e §3). Quem decide o que está ligado e o que falta é o api: aqui só se
// traduz o que ele devolveu. Valor desconhecido (api mais novo que a tela)
// aparece cru — nunca "undefined", nunca some.

const RECORD_MODE_LABELS: Record<string, string> = {
  off: "desligado (off)",
  integrated: "integrado ao PEC da cidade (integrated)",
  record: "prontuário no Rota Saúde (record)"
};

export function recordModeText(mode: string | null | undefined): string {
  if (!mode) return "—";
  return RECORD_MODE_LABELS[mode] ?? mode;
}

export function ibgeCodeText(code: string | null | undefined): string {
  return code ? code : "não preenchido";
}

// Pré-requisitos do catálogo (contratos §2).
const MISSING_LABELS: Record<string, string> = {
  record_mode_off: "modo de prontuário desligado",
  pec_url_missing: "endereço do PEC não preenchido",
  ibge_code_missing: "código IBGE não preenchido",
  // Módulo 24a (L20): territory_registry também exige a UF da cidade.
  uf_missing: "UF não preenchida",
  "credential_missing:ledi": "credencial LEDI não cadastrada",
  "credential_unauthorized:ledi": "credencial LEDI recusada no último teste",
  "credential_missing:cadsus": "credencial CADSUS não cadastrada",
  "credential_unauthorized:cadsus": "credencial CADSUS recusada no último teste",
  // Módulo 19 (19a): clinical_record só é utilizável no modo record.
  record_mode_not_record: "modo de prontuário diferente de record",
  // Módulo 19b: digital_signature exige clinical_record ligado e utilizável.
  clinical_record_disabled: "prontuário da atenção primária (clinical_record) desligado",
  // Módulo 19b: signature_psc_mock exige digital_signature ligada.
  digital_signature_disabled: "assinatura digital (digital_signature) desligada",
  // Módulo 19d: controlled_prescriptions exige clinical_documents ligado;
  // sncr_mock exige controlled_prescriptions ligado.
  clinical_documents_disabled: "documentos clínicos (clinical_documents) desligados",
  controlled_prescriptions_disabled: "receita de controlado (controlled_prescriptions) desligada",
  // Módulo 20: pec_external_view exige patient_timeline ligado e o modo
  // integrated; com a Divergência M3, também a origem e a chave do PEC.
  patient_timeline_disabled: "linha do tempo (patient_timeline) desligada",
  record_mode_not_integrated: "modo de prontuário diferente de integrated",
  pec_origin_missing: "endereço de origem do PEC não preenchido",
  pec_hmac_key_missing: "chave HMAC do PEC não gravada",
  // Módulo 21a: exam_fhir_inbound e exam_pec_bridge exigem exam_tracking;
  // exam_pec_bridge também pec_external_view; fake_lab exige exam_fhir_inbound.
  // exam_tracking exige record_mode (record_mode_off, já traduzido acima).
  exam_tracking_disabled: "rastreamento de exames (exam_tracking) desligado",
  exam_fhir_inbound_disabled: "entrada de resultados por FHIR (exam_fhir_inbound) desligada",
  pec_external_view_disabled: "página para os sistemas externos do PEC (pec_external_view) desligada",
  // Módulo 21b: municipal_lab exige exam_tracking (frase acima);
  // lab_hl7_inbound exige municipal_lab; fake_middleware exige lab_hl7_inbound.
  // Módulo 21c: lab_quality_control e lab_inventory exigem municipal_lab
  // (municipal_lab_disabled, abaixo) e são independentes entre si.
  municipal_lab_disabled: "laboratório municipal (municipal_lab) desligado",
  lab_hl7_inbound_disabled: "entrada de resultados por HL7 (lab_hl7_inbound) desligada",
  // Módulo 29 (ADR 0047): rnds_immunization exige vaccination e a credencial
  // rnds; rnds_mock exige rnds_immunization. Em produção, o envio também espera
  // o catálogo de imunobiológicos revisado.
  vaccination_disabled: "sala de vacina (vaccination) desligada",
  rnds_immunization_disabled: "envio das vacinas à RNDS (rnds_immunization) desligado",
  "credential_missing:rnds": "credencial RNDS não cadastrada",
  "credential_unauthorized:rnds": "credencial RNDS recusada no último teste",
  // Módulo 26c: rnds_regulation exige care_regulation, a credencial rnds_regulation
  // (gravada no dashboard), IBGE e UF; rnds_mock exige um dos dois envios
  // (rnds_sending_disabled, Q14), e o aviso cita só os envios ligados.
  "credential_missing:rnds_regulation": "credencial RNDS da regulação não cadastrada (o administrador da cidade grava no dashboard)",
  "credential_unauthorized:rnds_regulation": "credencial RNDS da regulação recusada no último teste",
  care_regulation_disabled: "regulação municipal (care_regulation) desligada ou incompleta",
  rnds_sending_disabled: "ligue antes um dos envios à RNDS (vacina ou regulação)",
  vaccination_catalog_under_review: "catálogo de imunobiológicos em revisão",
  // Módulo 30 (ADR 0048): tfd exige sanitary_transport e clinical_record (frase do 19b, acima).
  sanitary_transport_disabled: "transporte sanitário (sanitary_transport) desligado",
  // Módulo 32b (ADR 0050): urgency_stock_deduction exige urgency_care e pharmacy, ligados e utilizáveis; o api não propaga o pré-requisito do pré-requisito (prontuário desligado = urgency_care_disabled).
  urgency_care_disabled: "urgência e emergência (urgency_care) desligada",
  pharmacy_disabled: "farmácia e almoxarifado (pharmacy) desligada",
  // Módulo 33 (ADR 0051): ombudsman_anonymous_web exige ombudsman ligado e utilizável.
  ombudsman_disabled: "ouvidoria do SUS (ombudsman) desligada",
  // Módulo 24b (ADR 0052): home_visits exige territory_registry ligado e utilizável; sem IBGE, UF ou prontuário o cadastro fica ligado mas inutilizável, e o api manda só este código (não propaga o pré-requisito do pré-requisito).
  territory_registry_disabled: "cadastro individual e domiciliar (territory_registry) desligado ou incompleto",
  // Módulo 35a (ADR 0054): vector_control exige home_visits ligada e utilizável; com o cadastro territorial desligado ou incompleto a visita fica ligada mas inutilizável, e o api manda só este código.
  home_visits_disabled: "visita domiciliar e territorial (home_visits) desligada ou incompleta",
  // Módulo 27b: bnafar exige credential:bnafar (do ambiente em uso) e ibge_code; os domínios exigem bnafar e o interruptor do domínio (vector_supplies: vector_control ou zoonoses). bnafar_mock exige bnafar e só existe fora de produção (Q6).
  "credential_missing:bnafar": "credencial BNAFAR não cadastrada para o ambiente em uso (o administrador da cidade grava no dashboard)",
  "credential_unauthorized:bnafar": "credencial BNAFAR recusada no último teste",
  bnafar_disabled: "envio à BNAFAR (bnafar) desligado",
  vector_supplies_disabled: "vigilância ambiental (vector_control) e centro de zoonoses (zoonoses) desligados ou incompletos",
  // Módulo 27 (insumos): pharmacy_supplies exige pharmacy; supply_programs exige pharmacy_supplies e clinical_record (missing: pharmacy_supplies_disabled, clinical_record_disabled). Todos os ambientes, sem simulado; a bolsa no faturamento exige também procedure_billing, conferido na entrega.
  pharmacy_supplies_disabled: "insumos na farmácia (pharmacy_supplies) desligados",
  // O api não conseguiu ler o banco da cidade: usable vem false sem que se
  // saiba o que de fato falta (contratos §3). O liga/desliga continua.
  city_unreachable: "banco da cidade inalcançável — não deu para conferir",
  // Módulo 26b: care_regulation_apac exige care_regulation e a SIGTAP com financiamento (sigtap_billing_data_missing); a numeração, a FPO e os arquivos são da cidade, no dashboard.
  sigtap_billing_data_missing: "SIGTAP da competência incompleta — falta o financiamento (o operador carrega a tabela completa do DATASUS no api)"
};

// Nome em português de algumas chaves do catálogo (a chave crua continua na tela).
const FEATURE_LABELS: Record<string, string> = {
  signature_psc_mock: "PSC simulado (desenvolvimento)",
  // Módulo 19c: exige clinical_record (missing: clinical_record_disabled, já traduzido acima).
  clinical_documents: "Documentos clínicos (atestado, declaração, receita, requisição)",
  controlled_prescriptions: "Receita de controle especial e de antimicrobiano (SNCR)",
  sncr_mock: "SNCR simulado (desenvolvimento)",
  patient_timeline: "Linha do tempo do paciente",
  pec_external_view: "Página para os sistemas externos do PEC",
  // Módulo 21a (ADR 0036): fake_lab só existe fora de produção.
  exam_tracking: "Rastreamento de exames (pedido, regulação, prazos e resultado)",
  exam_fhir_inbound: "Entrada de resultados por FHIR (laboratórios)",
  exam_pec_bridge: "Solicitar exames pela tela de sistemas externos do PEC",
  fake_lab: "Laboratório simulado (desenvolvimento)",
  // Módulo 21b (ADR 0037): fake_middleware só existe fora de produção.
  municipal_lab: "Laboratório municipal (requisição, amostra, análise e laudo)",
  lab_hl7_inbound: "Entrada de resultados de aparelhos por HL7 (middleware)",
  fake_middleware: "Middleware simulado (desenvolvimento)",
  // Módulo 21c (ADR 0038): existem em todos os ambientes; nenhum é simulado.
  lab_quality_control: "Controle de qualidade do laboratório (CIQ e CEQ)",
  lab_inventory: "Estoque do laboratório",
  // Módulo 22 (ADR 0039): sem pré-requisito de modo de prontuário; exige o IBGE
  // da cidade (frase de ibge_code_missing, acima); todos os ambientes, sem simulado.
  procedure_billing: "Faturamento de procedimentos (BPA)",
  // Módulo 23 (ADR 0040): exige clinical_record (missing:
  // clinical_record_disabled, já traduzido acima); todos os ambientes, sem simulado.
  care_lines: "Linhas de cuidado",
  // Módulo 24a (ADR 0042): exige clinical_record, IBGE e UF (contrato L20; missing:
  // clinical_record_disabled, ibge_code_missing, uf_missing, já traduzidos acima);
  // todos os ambientes, sem simulado.
  territory_registry: "Cadastro individual e domiciliar",
  // Módulo 25 (ADR 0043): sem pré-requisito (nem o modo prontuário); a
  // sugestão na consulta exige clinical_record no dashboard e no api, não aqui.
  // Todos os ambientes, sem simulado.
  surveillance: "Vigilância epidemiológica",
  // Módulo 26a (ADR 0044): exige clinical_record (missing:
  // clinical_record_disabled, já traduzido acima); o pedido nasce na consulta.
  // Todos os ambientes, sem simulado.
  care_regulation: "Regulação municipal",
  // Módulo 27a (ADR 0045): sem pré-requisito (a receita externa não depende
  // do prontuário). Todos os ambientes, sem simulado.
  pharmacy: "Farmácia e almoxarifado",
  // Módulo 28 (ADR 0046): exige clinical_record (missing:
  // clinical_record_disabled, já traduzido acima); a consulta odontológica é
  // um tipo da consulta do 19a. Todos os ambientes, sem simulado.
  dental_care: "Saúde bucal",
  // Módulo 29 (ADR 0047): vaccination exige record_mode:record; rnds_immunization
  // exige vaccination e a credencial rnds da cidade (gravada no dashboard);
  // rnds_mock só fora de produção.
  vaccination: "Sala de vacina",
  rnds_immunization: "Envio das vacinas à RNDS (Ministério da Saúde)",
  rnds_mock: "RNDS simulada (desenvolvimento)",
  // Módulo 30 (ADR 0048): sanitary_transport sem pré-requisito; tfd exige
  // sanitary_transport e clinical_record (o laudo nasce da consulta). Todos os
  // ambientes, sem simulado.
  sanitary_transport: "Transporte sanitário",
  tfd: "Tratamento Fora de Domicílio (TFD)",
  // Módulo 31 (ADR 0049): exige clinical_record (missing: clinical_record_disabled, já traduzido acima). Todos os ambientes, sem simulado.
  psychosocial_care: "Atenção psicossocial (CAPS)",
  // Módulo 32a (ADR 0050): urgency_care exige clinical_record (missing: clinical_record_disabled, já traduzido acima); waiting_room_display é independente (UPA e UBS). Todos os ambientes, sem simulado.
  urgency_care: "Urgência e emergência (UPA)",
  waiting_room_display: "Painel de chamada na TV da sala de espera",
  // Módulo 32b (ADR 0050): exige urgency_care e pharmacy (frases acima). Todos os ambientes, sem simulado.
  urgency_stock_deduction: "Baixa de estoque na medicação da UPA",
  // Módulo 33 (ADR 0051): ombudsman sem pré-requisito (nem o modo prontuário); ombudsman_anonymous_web exige ombudsman (missing: ombudsman_disabled, acima). Todos os ambientes, sem simulado.
  ombudsman: "Ouvidoria do SUS",
  ombudsman_anonymous_web: "Denúncia anônima sem login (canal do cidadão)",
  // Módulo 24b (ADR 0052): home_visits exige territory_registry (missing: territory_registry_disabled, acima); collective_activities exige clinical_record (frase do 19b) e não depende do cadastro. Todos os ambientes, sem simulado.
  home_visits: "Visita domiciliar e territorial",
  collective_activities: "Atividade coletiva",
  // Módulo 35a (ADR 0054): vector_control exige home_visits (missing: home_visits_disabled, acima). Todos os ambientes, sem simulado; nunca chega ao cidadão.
  vector_control: "Vigilância ambiental (endemias)",
  // Módulo 35b (ADR 0054): zoonoses exige territory_registry (missing: territory_registry_disabled, acima) e não depende de vector_control. Todos os ambientes, sem simulado.
  zoonoses: "Centro de zoonoses",
  // Módulo 27b: ver o comentário de MISSING_LABELS. bnafar_mock só fora de produção.
  bnafar: "Envio à BNAFAR",
  bnafar_medications: "BNAFAR: medicamentos",
  bnafar_vector_supplies: "BNAFAR: endemias e zoonoses",
  bnafar_vaccines: "BNAFAR: vacinas",
  bnafar_mock: "BNAFAR simulado",
  // Módulo 26c (Q14): ver o comentário de MISSING_LABELS.
  rnds_regulation: "Envio da regulação à RNDS",
  // Módulo 27 (insumos): ver o comentário de MISSING_LABELS.
  pharmacy_supplies: "Insumos na farmácia",
  supply_programs: "Programas de insumos (diabetes e estomia)",
  // Módulo 26b: care_regulation_apac exige care_regulation e a SIGTAP com financiamento (sigtap_billing_data_missing); a numeração, a FPO e os arquivos são da cidade, no dashboard.
  care_regulation_apac: "Regulação por laudo (APAC, OCI e AIH)"
};

export function featureLabel(key: string): string | null {
  return FEATURE_LABELS[key] ?? null;
}

export function missingText(code: string): string {
  return MISSING_LABELS[code] ?? code;
}

export type FeatureView = { enabled: boolean; usable: boolean; missing: string[] };

// Três estados, nunca dois: "ligada" não quer dizer "utilizável" (contratos §1).
export function featureStatus(feature: FeatureView): { label: string; tone: Tone } {
  if (!feature.enabled) return { label: "desligada", tone: "neutral" };
  if (feature.usable) return { label: "ligada e utilizável", tone: "ok" };
  return { label: "ligada, falta pré-requisito", tone: "warn" };
}

export function missingSummary(missing: string[]): string {
  return missing.length === 0 ? "nada" : missing.map(missingText).join("; ");
}

// Erros de regra de setCityFeature (contratos §3): UserError { path, message },
// como as outras mutations. Se a mensagem vier como o código do contrato
// (unknown_city, unknown_feature), traduz; senão mostra a mensagem do api.
const SET_ERROR_LABELS: Record<string, string> = {
  unknown_city: "cidade inexistente",
  unknown_feature: "funcionalidade desconhecida pelo api"
};

export type UserErrorView = { path?: string | null; message: string };

export function setFeatureErrorText(errors: UserErrorView[]): string {
  if (errors.length === 0) return "não foi possível concluir — tente de novo";
  return errors.map((e) => SET_ERROR_LABELS[e.message] ?? e.message).join("; ");
}

// Frase depois do ato: diz o estado que o api devolveu, não o pedido.
export function doneText(feature: { key: string } & FeatureView): string {
  if (!feature.enabled) return `${feature.key} desligada.`;
  if (feature.usable) return `${feature.key} ligada e utilizável.`;
  return `${feature.key} ligada, mas ainda não utilizável — falta: ${missingSummary(feature.missing)}.`;
}
