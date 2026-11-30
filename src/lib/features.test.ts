import { describe, expect, it } from "vitest";
import {
  doneText, featureLabel, featureStatus, ibgeCodeText, missingSummary, missingText, recordModeText, setFeatureErrorText
} from "./features";

describe("recordModeText", () => {
  it("traduz os três modos", () => {
    expect(recordModeText("off")).toBe("desligado (off)");
    expect(recordModeText("integrated")).toBe("integrado ao PEC da cidade (integrated)");
    expect(recordModeText("record")).toBe("prontuário no Rota Saúde (record)");
  });

  it("modo desconhecido aparece cru, e ausente vira travessão", () => {
    expect(recordModeText("hybrid")).toBe("hybrid");
    expect(recordModeText(null)).toBe("—");
    expect(recordModeText(undefined)).toBe("—");
  });
});

describe("ibgeCodeText", () => {
  it("mostra o código ou diz que falta", () => {
    expect(ibgeCodeText("4106902")).toBe("4106902");
    expect(ibgeCodeText(null)).toBe("não preenchido");
    expect(ibgeCodeText(undefined)).toBe("não preenchido");
  });
});

describe("missingText e missingSummary", () => {
  it("pré-requisitos do prontuário e da assinatura têm frase", () => {
    expect(missingText("record_mode_not_record")).toBe("modo de prontuário diferente de record");
    expect(missingText("clinical_record_disabled")).toBe("prontuário da atenção primária (clinical_record) desligado");
    expect(missingText("digital_signature_disabled")).toBe("assinatura digital (digital_signature) desligada");
    expect(missingSummary([ "clinical_record_disabled" ])).toBe("prontuário da atenção primária (clinical_record) desligado");
  });

  it("pré-requisitos do 19d têm frase", () => {
    expect(missingText("clinical_documents_disabled")).toBe("documentos clínicos (clinical_documents) desligados");
    expect(missingText("controlled_prescriptions_disabled")).toBe("receita de controlado (controlled_prescriptions) desligada");
    expect(missingSummary([ "controlled_prescriptions_disabled" ])).toBe("receita de controlado (controlled_prescriptions) desligada");
  });

  it("pré-requisitos do módulo 20 têm frase", () => {
    expect(missingText("patient_timeline_disabled")).toBe("linha do tempo (patient_timeline) desligada");
    expect(missingText("record_mode_not_integrated")).toBe("modo de prontuário diferente de integrated");
    expect(missingText("pec_origin_missing")).toBe("endereço de origem do PEC não preenchido");
    expect(missingText("pec_hmac_key_missing")).toBe("chave HMAC do PEC não gravada");
    expect(missingSummary([ "patient_timeline_disabled", "record_mode_not_integrated" ]))
      .toBe("linha do tempo (patient_timeline) desligada; modo de prontuário diferente de integrated");
  });

  it("traduz cada pré-requisito do catálogo", () => {
    expect(missingText("record_mode_off")).toBe("modo de prontuário desligado");
    expect(missingText("pec_url_missing")).toBe("endereço do PEC não preenchido");
    expect(missingText("ibge_code_missing")).toBe("código IBGE não preenchido");
    expect(missingText("credential_missing:ledi")).toBe("credencial LEDI não cadastrada");
    expect(missingText("credential_unauthorized:ledi")).toBe("credencial LEDI recusada no último teste");
    expect(missingText("credential_missing:cadsus")).toBe("credencial CADSUS não cadastrada");
    expect(missingText("credential_unauthorized:cadsus")).toBe("credencial CADSUS recusada no último teste");
  });

  it("cidade inalcançável vira frase própria, não 'falta credencial'", () => {
    expect(missingText("city_unreachable")).toBe("banco da cidade inalcançável — não deu para conferir");
  });

  it("pré-requisito desconhecido (api mais novo) aparece cru", () => {
    expect(missingText("terminology_missing:sigtap")).toBe("terminology_missing:sigtap");
  });

  it("junta a lista; vazia é 'nada'", () => {
    expect(missingSummary([])).toBe("nada");
    expect(missingSummary([ "pec_url_missing", "credential_missing:ledi" ]))
      .toBe("endereço do PEC não preenchido; credencial LEDI não cadastrada");
  });
});

describe("featureStatus", () => {
  it("desligada, ligada e utilizável, ligada sem pré-requisito", () => {
    expect(featureStatus({ enabled: false, usable: false, missing: [ "pec_url_missing" ] }))
      .toEqual({ label: "desligada", tone: "neutral" });
    expect(featureStatus({ enabled: true, usable: true, missing: [] }))
      .toEqual({ label: "ligada e utilizável", tone: "ok" });
    expect(featureStatus({ enabled: true, usable: false, missing: [ "pec_url_missing" ] }))
      .toEqual({ label: "ligada, falta pré-requisito", tone: "warn" });
  });
});

describe("setFeatureErrorText", () => {
  it("traduz os erros do contrato e deixa cru o desconhecido", () => {
    expect(setFeatureErrorText([ { path: "key", message: "unknown_feature" } ])).toBe("funcionalidade desconhecida pelo api");
    expect(setFeatureErrorText([ { path: "citySlug", message: "unknown_city" } ])).toBe("cidade inexistente");
    expect(setFeatureErrorText([ { path: null, message: "rate_limited" } ])).toBe("rate_limited");
  });

  it("mensagem já em português passa como veio, e várias se juntam", () => {
    expect(setFeatureErrorText([
      { path: "citySlug", message: "cidade inexistente" }, { path: "key", message: "funcionalidade desconhecida" }
    ])).toBe("cidade inexistente; funcionalidade desconhecida");
  });

  it("lista vazia com ok=false vira a frase genérica", () => {
    expect(setFeatureErrorText([])).toBe("não foi possível concluir — tente de novo");
  });
});

describe("doneText", () => {
  it("diz o estado devolvido pelo api, inclusive ligada sem poder usar", () => {
    expect(doneText({ key: "ledi_export", enabled: false, usable: false, missing: [] }))
      .toBe("ledi_export desligada.");
    expect(doneText({ key: "cadsus_lookup", enabled: true, usable: true, missing: [] }))
      .toBe("cadsus_lookup ligada e utilizável.");
    expect(doneText({ key: "ledi_export", enabled: true, usable: false, missing: [ "credential_missing:ledi" ] }))
      .toBe("ledi_export ligada, mas ainda não utilizável — falta: credencial LEDI não cadastrada.");
  });
});

describe("featureLabel", () => {
  it("nomeia o PSC simulado; chave desconhecida é null", () => {
    expect(featureLabel("signature_psc_mock")).toBe("PSC simulado (desenvolvimento)");
    expect(featureLabel("ledi_export")).toBeNull();
    expect(featureLabel("pscnovo")).toBeNull();
  });

  it("as chaves do 19d têm nome em português", () => {
    expect(featureLabel("controlled_prescriptions")).toBe("Receita de controle especial e de antimicrobiano (SNCR)");
    expect(featureLabel("sncr_mock")).toBe("SNCR simulado (desenvolvimento)");
  });

  it("as chaves do módulo 20 têm nome em português", () => {
    expect(featureLabel("patient_timeline")).toBe("Linha do tempo do paciente");
    expect(featureLabel("pec_external_view")).toBe("Página para os sistemas externos do PEC");
  });
});

describe("featureLabel do 19c", () => {
  it("documentos clínicos têm nome em português; o pré-requisito já tem frase", () => {
    expect(featureLabel("clinical_documents")).toBe("Documentos clínicos (atestado, declaração, receita, requisição)");
    expect(missingText("clinical_record_disabled")).toBe("prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 21a", () => {
  it("as quatro chaves do 21a têm nome em português", () => {
    expect(featureLabel("exam_tracking")).toBe("Rastreamento de exames (pedido, regulação, prazos e resultado)");
    expect(featureLabel("exam_fhir_inbound")).toBe("Entrada de resultados por FHIR (laboratórios)");
    expect(featureLabel("exam_pec_bridge")).toBe("Solicitar exames pela tela de sistemas externos do PEC");
    expect(featureLabel("fake_lab")).toBe("Laboratório simulado (desenvolvimento)");
  });

  it("pré-requisitos do 21a têm frase", () => {
    expect(missingText("exam_tracking_disabled")).toBe("rastreamento de exames (exam_tracking) desligado");
    expect(missingText("exam_fhir_inbound_disabled")).toBe("entrada de resultados por FHIR (exam_fhir_inbound) desligada");
    expect(missingText("pec_external_view_disabled")).toBe("página para os sistemas externos do PEC (pec_external_view) desligada");
    expect(missingSummary([ "exam_tracking_disabled", "pec_external_view_disabled" ]))
      .toBe("rastreamento de exames (exam_tracking) desligado; página para os sistemas externos do PEC (pec_external_view) desligada");
    // exam_tracking exige record_mode (contrato A1): a frase já existe.
    expect(missingText("record_mode_off")).toBe("modo de prontuário desligado");
  });
});

describe("módulo 21b", () => {
  it("as três chaves do 21b têm nome em português", () => {
    expect(featureLabel("municipal_lab")).toBe("Laboratório municipal (requisição, amostra, análise e laudo)");
    expect(featureLabel("lab_hl7_inbound")).toBe("Entrada de resultados de aparelhos por HL7 (middleware)");
    expect(featureLabel("fake_middleware")).toBe("Middleware simulado (desenvolvimento)");
  });

  it("pré-requisitos do 21b têm frase", () => {
    expect(missingText("municipal_lab_disabled")).toBe("laboratório municipal (municipal_lab) desligado");
    expect(missingText("lab_hl7_inbound_disabled")).toBe("entrada de resultados por HL7 (lab_hl7_inbound) desligada");
    // municipal_lab exige exam_tracking: a frase do 21a já existe.
    expect(missingText("exam_tracking_disabled")).toBe("rastreamento de exames (exam_tracking) desligado");
    expect(missingSummary([ "municipal_lab_disabled", "lab_hl7_inbound_disabled" ]))
      .toBe("laboratório municipal (municipal_lab) desligado; entrada de resultados por HL7 (lab_hl7_inbound) desligada");
  });
});

describe("módulo 21c", () => {
  it("as duas chaves do 21c têm nome em português", () => {
    expect(featureLabel("lab_quality_control")).toBe("Controle de qualidade do laboratório (CIQ e CEQ)");
    expect(featureLabel("lab_inventory")).toBe("Estoque do laboratório");
  });

  it("o pré-requisito das duas é a frase do 21b, sem redefinir", () => {
    expect(missingText("municipal_lab_disabled")).toBe("laboratório municipal (municipal_lab) desligado");
    expect(missingSummary([ "municipal_lab_disabled" ])).toBe("laboratório municipal (municipal_lab) desligado");
  });

  it("nenhuma das duas é pré-requisito da outra: não existe frase para elas como missing", () => {
    expect(missingText("lab_quality_control_disabled")).toBe("lab_quality_control_disabled");
    expect(missingText("lab_inventory_disabled")).toBe("lab_inventory_disabled");
  });
});

describe("módulo 22", () => {
  it("procedure_billing tem nome em português, o mesmo do dashboard", () => {
    expect(featureLabel("procedure_billing")).toBe("Faturamento de procedimentos (BPA)");
  });

  it("o api exige o IBGE da cidade (M1): a frase é a do módulo 16, sem redefinir", () => {
    expect(missingText("ibge_code_missing")).toBe("código IBGE não preenchido");
    expect(missingSummary([ "ibge_code_missing" ])).toBe("código IBGE não preenchido");
  });

  it("não há frase de pré-requisito de modo para o faturamento: código assim apareceria cru", () => {
    // spec §3: sem pré-requisito de modo de prontuário.
    expect(missingText("procedure_billing_disabled")).toBe("procedure_billing_disabled");
    expect(missingText("billing_settings_missing")).toBe("billing_settings_missing");
  });
});

describe("módulo 23", () => {
  it("care_lines tem nome em português, o mesmo do dashboard", () => {
    expect(featureLabel("care_lines")).toBe("Linhas de cuidado");
  });

  it("fixa o pré-requisito: o prontuário, com a frase do módulo 19, sem redefinir", () => {
    expect(missingText("clinical_record_disabled")).toBe("prontuário da atenção primária (clinical_record) desligado");
    expect(missingSummary([ "clinical_record_disabled" ])).toBe("prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 24a", () => {
  it("territory_registry tem nome em português, o mesmo do dashboard", () => {
    expect(featureLabel("territory_registry")).toBe("Cadastro individual e domiciliar");
  });

  it("o pré-requisito é o prontuário: a frase do módulo 19, sem redefinir; código desconhecido cru", () => {
    expect(missingText("clinical_record_disabled")).toBe("prontuário da atenção primária (clinical_record) desligado");
    expect(missingSummary([ "clinical_record_disabled" ])).toBe("prontuário da atenção primária (clinical_record) desligado");
    expect(missingText("team_kind_missing")).toBe("team_kind_missing");
  });

  it("o api exige IBGE e UF: uf_missing tem frase; ibge_code_missing segue igual", () => {
    expect(missingText("uf_missing")).toBe("UF não preenchida");
    expect(missingText("ibge_code_missing")).toBe("código IBGE não preenchido");
    expect(missingSummary([ "ibge_code_missing", "uf_missing" ])).toBe("código IBGE não preenchido; UF não preenchida");
  });
});

describe("módulo 25", () => {
  it("surveillance tem nome em português, o mesmo do dashboard; missing desconhecido cru", () => {
    expect(featureLabel("surveillance")).toBe("Vigilância epidemiológica");
    expect(missingText("notifiable_list_missing")).toBe("notifiable_list_missing");
  });
});

describe("módulo 26a", () => {
  it("care_regulation tem nome em português, o mesmo do dashboard; missing desconhecido cru", () => {
    expect(featureLabel("care_regulation")).toBe("Regulação municipal");
    expect(missingText("regulation_settings_missing")).toBe("regulation_settings_missing");
  });

  it("o pré-requisito é o prontuário: a frase do módulo 19, sem redefinir", () => {
    expect(missingText("clinical_record_disabled")).toBe("prontuário da atenção primária (clinical_record) desligado");
    expect(missingSummary([ "clinical_record_disabled" ])).toBe("prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 27a", () => {
  it("pharmacy tem nome em português, o mesmo do dashboard; missing desconhecido cru", () => {
    expect(featureLabel("pharmacy")).toBe("Farmácia e almoxarifado");
    expect(missingText("pharmacy_settings_missing")).toBe("pharmacy_settings_missing");
  });
});

describe("módulo 28", () => {
  it("dental_care tem nome em português, o mesmo do dashboard; missing desconhecido cru", () => {
    expect(featureLabel("dental_care")).toBe("Saúde bucal");
    expect(missingText("ceo_profile_missing")).toBe("ceo_profile_missing");
  });

  it("o pré-requisito é o prontuário: a frase do módulo 19, sem redefinir", () => {
    expect(missingSummary([ "clinical_record_disabled" ])).toBe("prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 29", () => {
  it("módulo 29: nomes; missing desconhecido cru", () => {
    expect(featureLabel("vaccination")).toBe("Sala de vacina");
    expect(featureLabel("rnds_immunization")).toBe("Envio das vacinas à RNDS (Ministério da Saúde)");
    expect(featureLabel("rnds_mock")).toBe("RNDS simulada (desenvolvimento)");
    expect(missingText("rnds_cnes_missing")).toBe("rnds_cnes_missing");
  });

  it("rnds_immunization: sala, credencial ausente e recusada em português", () => {
    expect(missingSummary([ "vaccination_disabled", "credential_missing:rnds" ]))
      .toBe("sala de vacina (vaccination) desligada; credencial RNDS não cadastrada");
    expect(missingText("credential_unauthorized:rnds")).toBe("credencial RNDS recusada no último teste");
    expect(missingText("rnds_immunization_disabled")).toBe("envio das vacinas à RNDS (rnds_immunization) desligado");
  });

  it("catálogo de vacinas em revisão (só produção): frase própria", () => {
    expect(missingText("vaccination_catalog_under_review")).toBe("catálogo de imunobiológicos em revisão");
  });
});

describe("módulo 30", () => {
  it("módulo 30: nomes; missing desconhecido cru", () => {
    expect(featureLabel("sanitary_transport")).toBe("Transporte sanitário");
    expect(featureLabel("tfd")).toBe("Tratamento Fora de Domicílio (TFD)");
    expect(missingText("tfd_billing_unit_missing")).toBe("tfd_billing_unit_missing");
  });

  it("tfd: transporte e prontuário em português, sem redefinir a frase do 19b", () => {
    expect(missingSummary([ "sanitary_transport_disabled", "clinical_record_disabled" ]))
      .toBe("transporte sanitário (sanitary_transport) desligado; prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 31", () => {
  it("módulo 31: nome; missing desconhecido cru", () => {
    expect(featureLabel("psychosocial_care")).toBe("Atenção psicossocial (CAPS)");
    expect(missingText("caps_unit_missing")).toBe("caps_unit_missing");
  });

  it("psychosocial_care: o prontuário com a frase do 19b, sem redefinir", () => {
    expect(missingSummary([ "clinical_record_disabled" ]))
      .toBe("prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 32a", () => {
  it("módulo 32a: nomes; missing e chave desconhecidos crus", () => {
    expect(featureLabel("urgency_care")).toBe("Urgência e emergência (UPA)");
    expect(featureLabel("waiting_room_display")).toBe("Painel de chamada na TV da sala de espera");
    expect(missingText("upa_unit_missing")).toBe("upa_unit_missing");
  });

  it("urgency_care: o prontuário com a frase do 19b, sem redefinir", () => {
    expect(missingSummary([ "clinical_record_disabled" ]))
      .toBe("prontuário da atenção primária (clinical_record) desligado");
  });
});

describe("módulo 32b", () => {
  it("módulo 32b: nome e frases; missing desconhecido cru", () => {
    expect(featureLabel("urgency_stock_deduction")).toBe("Baixa de estoque na medicação da UPA");
    expect(missingText("urgency_care_disabled")).toBe("urgência e emergência (urgency_care) desligada");
    expect(missingText("pharmacy_disabled")).toBe("farmácia e almoxarifado (pharmacy) desligada");
    expect(missingText("upa_stock_location_missing")).toBe("upa_stock_location_missing");
  });

  it("urgency_stock_deduction: os dois pré-requisitos na ordem do requires", () => {
    expect(missingSummary([ "urgency_care_disabled", "pharmacy_disabled" ]))
      .toBe("urgência e emergência (urgency_care) desligada; farmácia e almoxarifado (pharmacy) desligada");
  });

  it("os nomes do 27a e do 32a não mudam", () => {
    expect(featureLabel("pharmacy")).toBe("Farmácia e almoxarifado");
    expect(featureLabel("urgency_care")).toBe("Urgência e emergência (UPA)");
  });
});

describe("módulo 33", () => {
  it("módulo 33: nomes e frase; missing desconhecido cru", () => {
    expect(featureLabel("ombudsman")).toBe("Ouvidoria do SUS");
    expect(featureLabel("ombudsman_anonymous_web")).toBe("Denúncia anônima sem login (canal do cidadão)");
    expect(missingText("ombudsman_disabled")).toBe("ouvidoria do SUS (ombudsman) desligada");
    expect(missingText("ombudsman_settings_missing")).toBe("ombudsman_settings_missing");
  });

  it("ombudsman_anonymous_web: a ouvidoria como único pré-requisito", () => {
    expect(missingSummary([ "ombudsman_disabled" ])).toBe("ouvidoria do SUS (ombudsman) desligada");
  });

  it("os nomes do 32b não mudam", () => {
    expect(featureLabel("urgency_stock_deduction")).toBe("Baixa de estoque na medicação da UPA");
    expect(missingText("pharmacy_disabled")).toBe("farmácia e almoxarifado (pharmacy) desligada");
  });
});

describe("módulo 24b", () => {
  it("módulo 24b: nomes, frase do cadastro; missing desconhecido cru", () => {
    expect(featureLabel("home_visits")).toBe("Visita domiciliar e territorial");
    expect(featureLabel("collective_activities")).toBe("Atividade coletiva");
    expect(missingText("territory_registry_disabled")).toBe("cadastro individual e domiciliar (territory_registry) desligado ou incompleto");
    expect(missingText("field_devices_missing")).toBe("field_devices_missing");
  });

  it("home_visits falta o cadastro; collective_activities reaproveita a frase do prontuário", () => {
    expect(missingSummary([ "territory_registry_disabled" ])).toBe("cadastro individual e domiciliar (territory_registry) desligado ou incompleto");
    expect(missingSummary([ "clinical_record_disabled" ])).toBe("prontuário da atenção primária (clinical_record) desligado");
  });

  it("os nomes do 24a e do 33 não mudam", () => {
    expect(featureLabel("territory_registry")).toBe("Cadastro individual e domiciliar");
    expect(featureLabel("ombudsman_anonymous_web")).toBe("Denúncia anônima sem login (canal do cidadão)");
    expect(missingText("ombudsman_disabled")).toBe("ouvidoria do SUS (ombudsman) desligada");
  });
});

describe("módulo 35a", () => {
  it("módulo 35a: nome, frase da visita; missing desconhecido cru", () => {
    expect(featureLabel("vector_control")).toBe("Vigilância ambiental (endemias)");
    expect(missingText("home_visits_disabled")).toBe("visita domiciliar e territorial (home_visits) desligada ou incompleta");
    expect(missingText("stock_location_missing")).toBe("stock_location_missing");
    expect(missingSummary([ "home_visits_disabled" ])).toBe("visita domiciliar e territorial (home_visits) desligada ou incompleta");
  });

  it("os nomes do 24b não mudam", () => {
    expect(featureLabel("home_visits")).toBe("Visita domiciliar e territorial");
    expect(missingText("territory_registry_disabled")).toBe("cadastro individual e domiciliar (territory_registry) desligado ou incompleto");
  });
});

describe("módulo 35b", () => {
  it("módulo 35b: nome; frase do cadastro; missing desconhecido cru", () => {
    expect(featureLabel("zoonoses")).toBe("Centro de zoonoses");
    expect(missingText("territory_registry_disabled")).toBe("cadastro individual e domiciliar (territory_registry) desligado ou incompleto");
    expect(missingSummary([ "territory_registry_disabled" ])).toBe("cadastro individual e domiciliar (territory_registry) desligado ou incompleto");
    expect(missingText("environmental_unit_missing")).toBe("environmental_unit_missing");
  });

  it("os nomes do 35a não mudam", () => {
    expect(featureLabel("vector_control")).toBe("Vigilância ambiental (endemias)");
    expect(missingText("home_visits_disabled")).toBe("visita domiciliar e territorial (home_visits) desligada ou incompleta");
  });
});

describe("módulo 27b", () => {
  it("nomes dos cinco interruptores da BNAFAR", () => {
    expect(featureLabel("bnafar")).toBe("Envio à BNAFAR");
    expect(featureLabel("bnafar_medications")).toBe("BNAFAR: medicamentos");
    expect(featureLabel("bnafar_vector_supplies")).toBe("BNAFAR: endemias e zoonoses");
    expect(featureLabel("bnafar_vaccines")).toBe("BNAFAR: vacinas");
    expect(featureLabel("bnafar_mock")).toBe("BNAFAR simulado");
  });

  it("frases de pré-requisito da BNAFAR", () => {
    expect(missingText("credential_missing:bnafar"))
      .toBe("credencial BNAFAR não cadastrada para o ambiente em uso (o administrador da cidade grava no dashboard)");
    expect(missingText("credential_unauthorized:bnafar")).toBe("credencial BNAFAR recusada no último teste");
    expect(missingText("bnafar_disabled")).toBe("envio à BNAFAR (bnafar) desligado");
    expect(missingText("vector_supplies_disabled"))
      .toBe("vigilância ambiental (vector_control) e centro de zoonoses (zoonoses) desligados ou incompletos");
  });

  it("missingSummary junta a frase nova com a do IBGE", () => {
    expect(missingSummary([ "credential_missing:bnafar", "ibge_code_missing" ])).toBe(
      "credencial BNAFAR não cadastrada para o ambiente em uso (o administrador da cidade grava no dashboard); código IBGE não preenchido"
    );
  });

  it("missing futuro volta cru", () => {
    expect(missingText("bnafar_catalog_missing")).toBe("bnafar_catalog_missing");
  });
});

describe("módulo 26c", () => {
  it("rótulo do envio da regulação", () => {
    expect(featureLabel("rnds_regulation")).toBe("Envio da regulação à RNDS");
  });

  it("frases de pré-requisito da regulação e do simulado", () => {
    expect(missingText("credential_missing:rnds_regulation"))
      .toBe("credencial RNDS da regulação não cadastrada (o administrador da cidade grava no dashboard)");
    expect(missingText("credential_unauthorized:rnds_regulation")).toBe("credencial RNDS da regulação recusada no último teste");
    expect(missingText("care_regulation_disabled")).toBe("regulação municipal (care_regulation) desligada ou incompleta");
    expect(missingText("rnds_sending_disabled")).toBe("ligue antes um dos envios à RNDS (vacina ou regulação)");
  });

  it("missingSummary junta as duas frases", () => {
    expect(missingSummary([ "credential_missing:rnds_regulation", "uf_missing" ])).toBe(
      "credencial RNDS da regulação não cadastrada (o administrador da cidade grava no dashboard); UF não preenchida"
    );
  });

  it("código futuro volta cru", () => {
    expect(missingText("regulation_settings_missing")).toBe("regulation_settings_missing");
  });

  it("os do 29 não mudam", () => {
    expect(featureLabel("rnds_mock")).toBe("RNDS simulada (desenvolvimento)");
    expect(missingText("rnds_immunization_disabled")).toBe("envio das vacinas à RNDS (rnds_immunization) desligado");
    expect(missingText("credential_missing:rnds")).toBe("credencial RNDS não cadastrada");
  });
});

describe("módulo 27 — insumos", () => {
  it("rótulos dos dois interruptores", () => {
    expect(featureLabel("pharmacy_supplies")).toBe("Insumos na farmácia");
    expect(featureLabel("supply_programs")).toBe("Programas de insumos (diabetes e estomia)");
  });

  it("frase do pré-requisito dos insumos", () => {
    expect(missingText("pharmacy_supplies_disabled")).toBe("insumos na farmácia (pharmacy_supplies) desligados");
  });

  it("missingSummary junta as duas frases", () => {
    expect(missingSummary([ "pharmacy_supplies_disabled", "clinical_record_disabled" ])).toBe(
      "insumos na farmácia (pharmacy_supplies) desligados; prontuário da atenção primária (clinical_record) desligado"
    );
  });

  it("código futuro volta cru", () => {
    expect(missingText("supply_catalog_missing")).toBe("supply_catalog_missing");
  });

  it("pharmacy e zoonoses não mudam", () => {
    expect(featureLabel("pharmacy")).toBe("Farmácia e almoxarifado");
    expect(missingText("pharmacy_disabled")).toBe("farmácia e almoxarifado (pharmacy) desligada");
    expect(featureLabel("zoonoses")).toBe("Centro de zoonoses");
  });
});

describe("módulo 26b — regulação por laudo", () => {
  const SIGTAP = "SIGTAP da competência incompleta — falta o financiamento (o operador carrega a tabela completa do DATASUS no api)";
  const REG = "regulação municipal (care_regulation) desligada ou incompleta";

  it("rótulo do interruptor", () => {
    expect(featureLabel("care_regulation_apac")).toBe("Regulação por laudo (APAC, OCI e AIH)");
  });

  it("frase do financiamento da SIGTAP", () => {
    expect(missingText("sigtap_billing_data_missing")).toBe(SIGTAP);
  });

  it("care_regulation_disabled segue como está (guarda: o 26b não a muda)", () => {
    expect(missingText("care_regulation_disabled")).toBe(REG);
  });

  it("missingSummary junta as duas frases", () => {
    expect(missingSummary([ "care_regulation_disabled", "sigtap_billing_data_missing" ])).toBe(`${REG}; ${SIGTAP}`);
  });

  it("código futuro volta cru", () => {
    expect(missingText("sigtap_compatibility_missing")).toBe("sigtap_compatibility_missing");
  });

  it("care_regulation não muda", () => {
    expect(featureLabel("care_regulation")).toBe("Regulação municipal");
  });
});
