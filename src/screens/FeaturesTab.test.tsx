import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { FeaturesTab } from "./FeaturesTab";
import { PSC_MOCK_NOTICE, PSC_REAL_NOTICE } from "../lib/signature";
import { SNCR_MOCK_NOTICE, SNCR_REAL_NOTICE } from "../lib/sncr";
import { FAKE_LAB_NOTICE } from "../lib/exams";
import { FAKE_MIDDLEWARE_NOTICE } from "../lib/lab";
import { RNDS_MOCK_NOTICE, RNDS_MOCK_NOTICE_BOTH, RNDS_MOCK_NOTICE_IDLE, RNDS_MOCK_NOTICE_REGULATION } from "../lib/rnds";
import { BNAFAR_MOCK_NOTICE } from "../lib/bnafar";

afterEach(cleanup);

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function bodyOf(call: unknown[]): { query: string; variables: Record<string, unknown> } {
  return JSON.parse((call[1] as RequestInit).body as string);
}
function calls(fetchMock: ReturnType<typeof vi.fn>, operation: string) {
  return fetchMock.mock.calls.filter((call) => bodyOf(call).query.includes(operation));
}

type Feature = {
  key: string; description: string; enabled: boolean; usable: boolean; missing: string[];
  changedAt: string | null; changedBy: string | null;
};
const LEDI_OFF: Feature = {
  key: "ledi_export", description: "Exportação LEDI para o PEC da cidade", enabled: false, usable: false,
  missing: [ "pec_url_missing", "credential_missing:ledi" ], changedAt: null, changedBy: null
};
const CADSUS_ON: Feature = {
  key: "cadsus_lookup", description: "Consulta ao CADSUS na validação presencial", enabled: true, usable: true,
  missing: [], changedAt: "2026-10-05T13:00:00Z", changedBy: "dev@local"
};

function featuresReply(features: Feature[], extra: Record<string, unknown> = {}) {
  return reply(200, {
    data: { city: { slug: "sp", recordMode: "integrated", profile: { ibgeCode: "3550308" }, features, ...extra } }
  });
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return render(<FeaturesTab slug="sp" />, { wrapper });
}

describe("FeaturesTab", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("lista chave, descrição, estado, o que falta e quem mudou; modo e IBGE só leitura", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LEDI_OFF, CADSUS_ON ])));
    renderTab();

    expect(await screen.findByText("ledi_export")).not.toBeNull();
    expect(screen.getByText("Exportação LEDI para o PEC da cidade")).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(screen.getByText("endereço do PEC não preenchido; credencial LEDI não cadastrada")).not.toBeNull();
    expect(screen.getByText("nunca alterada")).not.toBeNull();

    expect(screen.getByText("cadsus_lookup")).not.toBeNull();
    expect(screen.getByText("ligada e utilizável")).not.toBeNull();
    expect(screen.getByText("nada")).not.toBeNull();
    expect(screen.getByText(/05\/10\/2026, 10:00 — dev@local/)).not.toBeNull();

    expect(screen.getByText("integrado ao PEC da cidade (integrated)")).not.toBeNull();
    expect(screen.getByText("3550308")).not.toBeNull();
    // Modo e IBGE não têm controle de edição aqui.
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("cidade sem IBGE e em modo off: diz o que falta, sem 'null'", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(
      featuresReply([ LEDI_OFF ], { recordMode: "off", profile: { ibgeCode: null } })
    ));
    renderTab();

    expect(await screen.findByText("desligado (off)")).not.toBeNull();
    expect(screen.getByText("não preenchido")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("um clique só não muda nada; o segundo liga, e a tela diz o que o api devolveu", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = {
      ...LEDI_OFF, enabled: true, changedAt: "2026-10-05T18:00:00Z", changedBy: "dev@local"
    };
    let listed = [ LEDI_OFF, CADSUS_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn, CADSUS_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();
    await screen.findByText("ledi_export");

    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "confirmar: ligar ledi_export" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "ledi_export", enabled: true });

    // Ligar sem os pré-requisitos é permitido; a tela não esconde o que falta.
    expect((await screen.findByRole("status")).textContent).toBe(
      "ledi_export ligada, mas ainda não utilizável — falta: endereço do PEC não preenchido; credencial LEDI não cadastrada."
    );
    // A lista foi relida: o estado novo aparece na tabela.
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(calls(fetchMock, "query CityFeatures")).toHaveLength(2);
  });

  it("desligar manda enabled=false", async () => {
    const user = userEvent.setup();
    const turnedOff: Feature = { ...CADSUS_ON, enabled: false, usable: false };
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOff } } }));
      }
      return Promise.resolve(featuresReply([ CADSUS_ON ]));
    });
    renderTab();
    await screen.findByText("cadsus_lookup");

    await user.click(screen.getByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar cadsus_lookup" }));

    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables.enabled).toBe(false);
    expect((await screen.findByRole("status")).textContent).toBe("cadsus_lookup desligada.");
  });

  it("erro de regra (unknown_feature) aparece traduzido e não relê a lista", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        return Promise.resolve(reply(200, {
          data: { setCityFeature: { ok: false, errors: [ { path: "key", message: "unknown_feature" } ], feature: null } }
        }));
      }
      return Promise.resolve(featuresReply([ LEDI_OFF ]));
    });
    renderTab();
    await screen.findByText("ledi_export");

    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar ledi_export" }));

    expect((await screen.findByRole("alert")).textContent).toBe("funcionalidade desconhecida pelo api");
    expect(screen.queryByRole("status")).toBeNull();
    expect(calls(fetchMock, "query CityFeatures")).toHaveLength(1);
  });

  it("recusa do envelope (payload nulo) mostra código e motivo", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        return Promise.resolve(reply(200, {
          data: { setCityFeature: null },
          errors: [ {
            message: "cidade fora do escopo do token", path: [ "setCityFeature" ],
            extensions: { code: "CITY_OUT_OF_SCOPE" }
          } ]
        }));
      }
      return Promise.resolve(featuresReply([ LEDI_OFF ]));
    });
    renderTab();
    await screen.findByText("ledi_export");

    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar ledi_export" }));

    expect((await screen.findByRole("alert")).textContent).toBe("CITY_OUT_OF_SCOPE — cidade fora do escopo do token");
  });

  it("cidade inalcançável: features degrada, o IBGE diz indisponível e o liga/desliga continua", async () => {
    const user = userEvent.setup();
    const unreachable: Feature = { ...LEDI_OFF, usable: false, missing: [ "city_unreachable" ] };
    const turnedOn: Feature = { ...unreachable, enabled: true, changedAt: "2026-10-05T18:00:00Z", changedBy: "dev@local" };
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(reply(200, {
        data: { city: { slug: "sp", recordMode: "record", profile: null, features: [ unreachable ] } },
        errors: [ {
          message: "banco da cidade inacessível", path: [ "city", "profile" ],
          extensions: { code: "CITY_UNREACHABLE" }
        } ]
      }));
    });
    renderTab();

    expect(await screen.findByText("banco da cidade inalcançável — não deu para conferir")).not.toBeNull();
    expect(screen.getByText("indisponível (CITY_UNREACHABLE)")).not.toBeNull();
    expect(screen.getByText("prontuário no Rota Saúde (record)")).not.toBeNull();
    // "não preenchido" afirmaria que a cidade não tem IBGE — e não se sabe.
    expect(screen.queryByText("não preenchido")).toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar ledi_export" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect((await screen.findByRole("status")).textContent).toBe(
      "ledi_export ligada, mas ainda não utilizável — falta: banco da cidade inalcançável — não deu para conferir."
    );
  });

  it("erro de campo em features (cidade arquivada) mostra código e mensagem, sem botões", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(200, {
      data: { city: null },
      errors: [ {
        message: "cidade arquivada", path: [ "city", "features" ],
        extensions: { code: "CITY_ARCHIVED" }
      } ]
    })));
    renderTab();

    expect((await screen.findByRole("alert")).textContent).toBe("CITY_ARCHIVED — cidade arquivada");
    expect(screen.queryByRole("button", { name: "ligar" })).toBeNull();
  });

  it("api antiga sem os campos: a aba explica a ordem de deploy", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(200, {
      errors: [ {
        message: "Field 'recordMode' doesn't exist on type 'City'",
        extensions: { code: "undefinedField", typeName: "City", fieldName: "recordMode" }
      } ]
    })));
    renderTab();

    expect((await screen.findByRole("alert")).textContent)
      .toMatch(/o api do módulo 16 precisa subir antes do maintenance/);
  });

  it("ato aceito sem feature devolvida: diz que foi feito e relê a lista", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: null } } }));
      }
      return Promise.resolve(featuresReply([ LEDI_OFF ]));
    });
    renderTab();
    await screen.findByText("ledi_export");

    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar ledi_export" }));

    expect((await screen.findByRole("status")).textContent).toBe("feito — confira o estado na lista.");
    await waitFor(() => expect(calls(fetchMock, "query CityFeatures")).toHaveLength(2));
  });

  it("erro de campo em recordMode com city nula mostra código e mensagem", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(200, {
      data: { city: null },
      errors: [ {
        message: "falha ao ler", path: [ "city", "recordMode" ],
        extensions: { code: "CITY_READ_FAILED" }
      } ]
    })));
    renderTab();

    expect((await screen.findByRole("alert")).textContent).toBe("CITY_READ_FAILED — falha ao ler");
    expect(screen.queryByRole("button", { name: "ligar" })).toBeNull();
  });
});

describe("FeaturesTab — assinatura digital (módulo 19b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const SIGNATURE_OFF: Feature = {
    key: "digital_signature", description: "Assinatura digital ICP-Brasil da consulta", enabled: false, usable: false,
    missing: [ "clinical_record_disabled" ], changedAt: null, changedBy: null
  };
  const PSC_MOCK_OFF: Feature = {
    key: "signature_psc_mock", description: "PSC simulado para desenvolvimento", enabled: false, usable: false,
    missing: [ "digital_signature_disabled" ], changedAt: null, changedBy: null
  };
  const PSC_MOCK_ON: Feature = { ...PSC_MOCK_OFF, enabled: true, changedAt: "2026-10-08T13:00:00Z", changedBy: "dev@local" };
  const platform = () => reply(200, { data: {
    signatureProviders: [ { key: "vidaas", configured: true, lastCheckAt: null, lastCheckOk: null } ],
    signerStatus: { reachable: true, version: "1.0.0", crlUpdatedAt: new Date().toISOString() }
  } });
  function withCatalog(features: Feature[]) {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SignaturePlatform")) return Promise.resolve(platform());
      return Promise.resolve(featuresReply(features));
    });
  }

  it("digital_signature pelo mecanismo genérico: falta o modo de prontuário e liga com dois cliques", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...SIGNATURE_OFF, enabled: true, changedAt: "2026-10-08T13:00:00Z", changedBy: "dev@local" };
    let listed = [ SIGNATURE_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SignaturePlatform")) return Promise.resolve(platform());
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    expect(await screen.findByText("digital_signature")).not.toBeNull();
    expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar digital_signature" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "digital_signature", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "digital_signature ligada, mas ainda não utilizável — falta: prontuário da atenção primária (clinical_record) desligado."
    );
  });

  it("com digital_signature no catálogo mostra os prestadores do ambiente; sem ela, nem consulta", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SignaturePlatform")) return Promise.resolve(platform());
      return Promise.resolve(featuresReply([ SIGNATURE_OFF ]));
    });
    renderTab();
    expect(await screen.findByRole("region", { name: "Assinatura digital — prestadores e signer (todas as cidades do ambiente)" }))
      .not.toBeNull();
    expect(await screen.findByText("VIDaaS (vidaas)")).not.toBeNull();
    cleanup();

    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LEDI_OFF ])));
    renderTab();
    await screen.findByText("ledi_export");
    expect(calls(fetchMock, "query SignaturePlatform")).toHaveLength(0);
  });

  it("api sem o 19b: o quadro explica a ordem de deploy e a aba segue", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SignaturePlatform")) {
        return Promise.resolve(reply(200, { errors: [ {
          message: "Field 'signatureProviders' doesn't exist on type 'Query'",
          extensions: { code: "undefinedField", typeName: "Query", fieldName: "signatureProviders" }
        } ] }));
      }
      return Promise.resolve(featuresReply([ SIGNATURE_OFF ]));
    });
    renderTab();
    expect((await screen.findByRole("alert")).textContent).toMatch(/o api do módulo 19b precisa subir antes do maintenance/);
    expect(screen.getByText("digital_signature")).not.toBeNull();
    expect(screen.getByRole("button", { name: "ligar" })).not.toBeNull();
  });

  it("signature_psc_mock tem rótulo e diz o pré-requisito", async () => {
    withCatalog([ SIGNATURE_OFF, PSC_MOCK_OFF ]);
    renderTab();
    expect(await screen.findByText("signature_psc_mock")).not.toBeNull();
    expect(screen.getByText("PSC simulado (desenvolvimento)")).not.toBeNull();
    expect(screen.getByText("assinatura digital (digital_signature) desligada")).not.toBeNull();
  });

  it("PSC simulado ligado: aviso na aba e no quadro", async () => {
    withCatalog([ SIGNATURE_OFF, PSC_MOCK_ON ]);
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do PSC" })).textContent).toBe(PSC_MOCK_NOTICE);
    expect(screen.getByRole("note", { name: "modo do PSC desta cidade" }).textContent).toBe(PSC_MOCK_NOTICE);
  });

  it("ligar signature_psc_mock por dois cliques: após o refetch a aba avisa", async () => {
    const user = userEvent.setup();
    let listed = [ SIGNATURE_OFF, PSC_MOCK_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SignaturePlatform")) return Promise.resolve(platform());
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ SIGNATURE_OFF, PSC_MOCK_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: PSC_MOCK_ON } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("signature_psc_mock")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo do PSC" })).toBeNull();
    // Duas linhas desligadas (digital_signature, signature_psc_mock): a do PSC é a segunda.
    await user.click(screen.getAllByRole("button", { name: "ligar" })[1]);
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar signature_psc_mock" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect((await screen.findByRole("note", { name: "modo do PSC" })).textContent).toBe(PSC_MOCK_NOTICE);
  });

  it("PSC simulado desligado: sem aviso na aba; o quadro diz prestadores reais", async () => {
    withCatalog([ SIGNATURE_OFF, PSC_MOCK_OFF ]);
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do PSC desta cidade" })).textContent).toBe(PSC_REAL_NOTICE);
    expect(screen.queryByRole("note", { name: "modo do PSC" })).toBeNull();
  });

  it("catálogo sem o interruptor (produção): nada quebra", async () => {
    withCatalog([ SIGNATURE_OFF ]);
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do PSC desta cidade" })).textContent).toBe(PSC_REAL_NOTICE);
    await screen.findByText("VIDaaS (vidaas)");
    expect(screen.queryByText("signature_psc_mock")).toBeNull();
    expect(screen.queryByRole("note", { name: "modo do PSC" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });

  it("clinical_documents pelo mecanismo genérico: nome em português, falta o modo de prontuário e liga com dois cliques", async () => {
    const user = userEvent.setup();
    const DOCS_OFF: Feature = {
      key: "clinical_documents", description: "Documentos clínicos da consulta", enabled: false, usable: false,
      missing: [ "clinical_record_disabled" ], changedAt: null, changedBy: null
    };
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      if (body.query.includes("mutation SetCityFeature")) {
        return Promise.resolve(reply(200, { data: { setCityFeature: {
          ok: true, errors: [],
          feature: { ...DOCS_OFF, enabled: true, changedAt: "2026-10-09T12:00:00Z", changedBy: "dev@local" }
        } } }));
      }
      return Promise.resolve(featuresReply([ DOCS_OFF ]));
    });
    renderTab();

    expect(await screen.findByText("clinical_documents")).not.toBeNull();
    expect(screen.getByText("Documentos clínicos (atestado, declaração, receita, requisição)")).not.toBeNull();
    expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar clinical_documents" }));

    expect(await screen.findByText(
      "clinical_documents ligada, mas ainda não utilizável — falta: prontuário da atenção primária (clinical_record) desligado."
    )).not.toBeNull();
    const sent = calls(fetchMock, "mutation SetCityFeature");
    expect(sent).toHaveLength(1);
    expect(bodyOf(sent[0]).variables).toEqual({ citySlug: "sp", key: "clinical_documents", enabled: true });
  });
});

describe("FeaturesTab — receita de controlado e SNCR (módulo 19d)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const CONTROLLED_OFF: Feature = {
    key: "controlled_prescriptions", description: "Receita de controle especial e de antimicrobiano com número SNCR",
    enabled: false, usable: false, missing: [ "clinical_documents_disabled" ], changedAt: null, changedBy: null
  };
  const SNCR_MOCK_OFF: Feature = {
    key: "sncr_mock", description: "SNCR simulado para desenvolvimento", enabled: false, usable: false,
    missing: [ "controlled_prescriptions_disabled" ], changedAt: null, changedBy: null
  };
  const SNCR_MOCK_ON: Feature = { ...SNCR_MOCK_OFF, enabled: true, changedAt: "2026-10-10T13:00:00Z", changedBy: "dev@local" };
  const sncrPlatform = () => reply(200, { data: {
    sncrStatus: { configured: false, reachable: false, lastCheckAt: null, simulatedAvailable: true }
  } });
  function withCatalog(features: Feature[]) {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SncrPlatform")) return Promise.resolve(sncrPlatform());
      return Promise.resolve(featuresReply(features));
    });
  }

  it("controlled_prescriptions pelo mecanismo genérico: falta documentos clínicos e liga com dois cliques", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...CONTROLLED_OFF, enabled: true, changedAt: "2026-10-10T13:00:00Z", changedBy: "dev@local" };
    let listed = [ CONTROLLED_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SncrPlatform")) return Promise.resolve(sncrPlatform());
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    expect(await screen.findByText("controlled_prescriptions")).not.toBeNull();
    expect(screen.getByText("Receita de controle especial e de antimicrobiano (SNCR)")).not.toBeNull();
    expect(screen.getByText("documentos clínicos (clinical_documents) desligados")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar controlled_prescriptions" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "controlled_prescriptions", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "controlled_prescriptions ligada, mas ainda não utilizável — falta: documentos clínicos (clinical_documents) desligados."
    );
  });

  it("com controlled_prescriptions no catálogo mostra o quadro do SNCR; sem ela, nem consulta", async () => {
    withCatalog([ CONTROLLED_OFF ]);
    renderTab();
    expect(await screen.findByRole("region", { name: "SNCR da Anvisa — numeração de receitas (todas as cidades do ambiente)" }))
      .not.toBeNull();
    expect(await screen.findByText("sem credencial — SNCR real não configurado")).not.toBeNull();
    cleanup();

    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LEDI_OFF ])));
    renderTab();
    await screen.findByText("ledi_export");
    expect(calls(fetchMock, "query SncrPlatform")).toHaveLength(0);
  });

  it("api sem o 19d: o quadro explica a ordem de deploy e a aba segue", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SncrPlatform")) {
        return Promise.resolve(reply(200, { errors: [ {
          message: "Field 'sncrStatus' doesn't exist on type 'Query'",
          extensions: { code: "undefinedField", typeName: "Query", fieldName: "sncrStatus" }
        } ] }));
      }
      return Promise.resolve(featuresReply([ CONTROLLED_OFF ]));
    });
    renderTab();
    expect((await screen.findByRole("alert")).textContent).toMatch(/o api do módulo 19d precisa subir antes do maintenance/);
    expect(screen.getByText("controlled_prescriptions")).not.toBeNull();
    expect(screen.getByRole("button", { name: "ligar" })).not.toBeNull();
  });

  it("sncr_mock tem rótulo e diz o pré-requisito", async () => {
    withCatalog([ CONTROLLED_OFF, SNCR_MOCK_OFF ]);
    renderTab();
    expect(await screen.findByText("sncr_mock")).not.toBeNull();
    expect(screen.getByText("SNCR simulado (desenvolvimento)")).not.toBeNull();
    expect(screen.getByText("receita de controlado (controlled_prescriptions) desligada")).not.toBeNull();
  });

  it("SNCR simulado ligado: aviso na aba e no quadro", async () => {
    withCatalog([ CONTROLLED_OFF, SNCR_MOCK_ON ]);
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do SNCR" })).textContent).toBe(SNCR_MOCK_NOTICE);
    expect(screen.getByRole("note", { name: "modo do SNCR desta cidade" }).textContent).toBe(SNCR_MOCK_NOTICE);
  });

  it("ligar sncr_mock por dois cliques: após o refetch a aba avisa", async () => {
    const user = userEvent.setup();
    let listed = [ CONTROLLED_OFF, SNCR_MOCK_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SncrPlatform")) return Promise.resolve(sncrPlatform());
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ CONTROLLED_OFF, SNCR_MOCK_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: SNCR_MOCK_ON } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("sncr_mock")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo do SNCR" })).toBeNull();
    // Duas linhas desligadas (controlled_prescriptions, sncr_mock): a do SNCR simulado é a segunda.
    await user.click(screen.getAllByRole("button", { name: "ligar" })[1]);
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar sncr_mock" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "sncr_mock", enabled: true });
    expect((await screen.findByRole("note", { name: "modo do SNCR" })).textContent).toBe(SNCR_MOCK_NOTICE);
  });

  it("SNCR simulado desligado: sem aviso na aba; o quadro diz SNCR real", async () => {
    withCatalog([ CONTROLLED_OFF, SNCR_MOCK_OFF ]);
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do SNCR desta cidade" })).textContent).toBe(SNCR_REAL_NOTICE);
    expect(screen.queryByRole("note", { name: "modo do SNCR" })).toBeNull();
  });

  it("catálogo sem sncr_mock (produção): nada quebra e nada diz simulado", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query SncrPlatform")) {
        return Promise.resolve(reply(200, { data: {
          sncrStatus: { configured: true, reachable: true, lastCheckAt: "2026-10-10T12:00:00Z", simulatedAvailable: false }
        } }));
      }
      return Promise.resolve(featuresReply([ { ...CONTROLLED_OFF, enabled: true, usable: true, missing: [] } ]));
    });
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do SNCR desta cidade" })).textContent).toBe(SNCR_REAL_NOTICE);
    await screen.findByText("SNCR simulado indisponível neste ambiente (produção)");
    expect(screen.queryByText("sncr_mock")).toBeNull();
    expect(screen.queryByRole("note", { name: "modo do SNCR" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — linha do tempo e página do PEC (módulo 20)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const TIMELINE_OFF: Feature = {
    key: "patient_timeline", description: "Linha do tempo do paciente (profissional e cidadão)",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  // M3 aceita: sem origem ou sem chave, o catálogo também diz o que falta.
  const PEC_OFF: Feature = {
    key: "pec_external_view", description: "Página para a tela de sistemas externos do e-SUS PEC",
    enabled: false, usable: false,
    missing: [ "patient_timeline_disabled", "record_mode_not_integrated", "pec_origin_missing", "pec_hmac_key_missing" ],
    changedAt: null, changedBy: null
  };
  const PEC_MISSING_TEXT =
    "linha do tempo (patient_timeline) desligada; modo de prontuário diferente de integrated; " +
    "endereço de origem do PEC não preenchido; chave HMAC do PEC não gravada";
  const pecConfig = () => reply(200, { data: {
    cityPecConfig: { pecOrigin: null, hmacKeyConfigured: false, hmacKeyUpdatedAt: null }
  } });

  it("patient_timeline tem rótulo e liga com dois cliques, sem pré-requisito", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...TIMELINE_OFF, enabled: true, usable: true, changedAt: "2026-10-11T13:00:00Z", changedBy: "dev@local" };
    let listed = [ TIMELINE_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();
    expect(await screen.findByText("patient_timeline")).not.toBeNull();
    expect(screen.getByText("Linha do tempo do paciente")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar patient_timeline" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "patient_timeline", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe("patient_timeline ligada e utilizável.");
    expect(calls(fetchMock, "query CityPecConfig")).toHaveLength(0);
  });

  it("pec_external_view pelo mecanismo genérico: falta linha do tempo, modo integrado, origem e chave", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...PEC_OFF, enabled: true, changedAt: "2026-10-11T13:00:00Z", changedBy: "dev@local" };
    let listed = [ PEC_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query CityPecConfig")) return Promise.resolve(pecConfig());
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();
    expect(await screen.findByText("pec_external_view")).not.toBeNull();
    expect(screen.getByText("Página para os sistemas externos do PEC")).not.toBeNull();
    expect(screen.getByText(PEC_MISSING_TEXT)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar pec_external_view" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      `pec_external_view ligada, mas ainda não utilizável — falta: ${PEC_MISSING_TEXT}.`
    );
  });

  it("com pec_external_view no catálogo mostra o quadro do PEC; sem ela, nem consulta", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query CityPecConfig")) return Promise.resolve(pecConfig());
      return Promise.resolve(featuresReply([ TIMELINE_OFF, PEC_OFF ]));
    });
    renderTab();
    expect(await screen.findByRole("region", { name: "Página do PEC (sistemas externos)" })).not.toBeNull();
    expect(await screen.findByText("chave não gravada — o PEC não consegue abrir a página")).not.toBeNull();
    expect(bodyOf(calls(fetchMock, "query CityPecConfig")[0]).variables).toEqual({ slug: "sp" });
    cleanup();

    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LEDI_OFF ])));
    renderTab();
    await screen.findByText("ledi_export");
    expect(calls(fetchMock, "query CityPecConfig")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "Página do PEC (sistemas externos)" })).toBeNull();
  });

  it("api sem o módulo 20: o quadro explica a ordem de deploy e a aba segue", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query CityPecConfig")) {
        return Promise.resolve(reply(200, { errors: [ {
          message: "Field 'cityPecConfig' doesn't exist on type 'Query'",
          extensions: { code: "undefinedField", typeName: "Query", fieldName: "cityPecConfig" }
        } ] }));
      }
      return Promise.resolve(featuresReply([ PEC_OFF ]));
    });
    renderTab();
    expect((await screen.findByRole("alert")).textContent).toMatch(/o api do módulo 20 precisa subir antes do maintenance/);
    expect(screen.getByText("pec_external_view")).not.toBeNull();
    expect(screen.getByRole("button", { name: "ligar" })).not.toBeNull();
  });

  it("gravar a chave relê a lista: o 'falta' de pec_external_view acompanha o quadro", async () => {
    const user = userEvent.setup();
    const before: Feature = { ...PEC_OFF, enabled: true, missing: [ "pec_hmac_key_missing" ] };
    const after: Feature = { ...before, missing: [] };
    let keyWritten = false;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation RotateCityPecHmacKey")) {
        keyWritten = true;
        return Promise.resolve(reply(200, { data: { rotateCityPecHmacKey: { ok: true, errors: [] } } }));
      }
      if (body.query.includes("query CityPecConfig")) {
        return Promise.resolve(reply(200, { data: { cityPecConfig: {
          pecOrigin: "https://pec.sp.gov.br", hmacKeyConfigured: keyWritten, hmacKeyUpdatedAt: keyWritten ? "2026-10-11T13:00:00Z" : null
        } } }));
      }
      return Promise.resolve(featuresReply([ keyWritten ? after : before ]));
    });
    renderTab();
    expect(await screen.findByText("chave HMAC do PEC não gravada")).not.toBeNull();
    await user.type(await screen.findByLabelText("Chave de assinatura do PEC"), "9f2c4e7a1b3d5f60a8c2e4f6b1d3a5c7");
    await user.type(screen.getByLabelText("Código do autenticador"), "123456");
    await user.click(screen.getByRole("button", { name: "gravar a chave" }));
    await user.click(screen.getByRole("button", { name: "confirmar: gravar a chave HMAC" }));
    await waitFor(() => expect(calls(fetchMock, "query CityFeatures")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText("chave HMAC do PEC não gravada")).toBeNull());
  });

  it("trocar de cidade remonta o quadro do PEC: o texto digitado de uma cidade não vai para a outra", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("query CityPecConfig")) return Promise.resolve(pecConfig());
      return Promise.resolve(featuresReply([ PEC_OFF ]));
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Cache já quente da outra cidade: a aba não passa por "carregando" e só a key remonta o quadro.
    client.setQueryData([ "city", "rio", "features" ], {
      data: { city: { slug: "rio", recordMode: "integrated", profile: { ibgeCode: "3304557" }, features: [ PEC_OFF ] } },
      fieldErrors: []
    });
    const tree = (slug: string) => <QueryClientProvider client={client}><FeaturesTab slug={slug} /></QueryClientProvider>;
    const { rerender } = render(tree("sp"));
    const field = (await screen.findByLabelText("Endereço de origem do PEC")) as HTMLInputElement;
    await user.type(field, "https://rascunho.sp.gov.br");
    expect(field.value).toBe("https://rascunho.sp.gov.br");
    rerender(tree("rio"));
    await waitFor(() => expect(calls(fetchMock, "query CityPecConfig").some((c) => bodyOf(c).variables.slug === "rio")).toBe(true));
    expect((await screen.findByLabelText("Endereço de origem do PEC") as HTMLInputElement).value).toBe("");
  });
});

describe("FeaturesTab — rastreamento de exames (módulo 21a)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const TRACKING_OFF: Feature = {
    key: "exam_tracking", description: "Rastreamento do exame do pedido ao resultado",
    enabled: false, usable: false, missing: [ "record_mode_off" ], changedAt: null, changedBy: null
  };
  const FHIR_OFF: Feature = {
    key: "exam_fhir_inbound", description: "Entrada FHIR de resultados", enabled: false, usable: false,
    missing: [ "exam_tracking_disabled" ], changedAt: null, changedBy: null
  };
  const BRIDGE_OFF: Feature = {
    key: "exam_pec_bridge", description: "Solicitar exames pela ponte do PEC", enabled: false, usable: false,
    missing: [ "exam_tracking_disabled", "pec_external_view_disabled" ], changedAt: null, changedBy: null
  };
  const LAB_OFF: Feature = {
    key: "fake_lab", description: "Laboratório simulado do compose de dev", enabled: false, usable: false,
    missing: [ "exam_fhir_inbound_disabled" ], changedAt: null, changedBy: null
  };
  const LAB_ON: Feature = { ...LAB_OFF, enabled: true, changedAt: "2026-10-13T13:00:00Z", changedBy: "dev@local" };

  it("exam_tracking pelo mecanismo genérico: nome em português, falta o modo de prontuário e liga com dois cliques", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...TRACKING_OFF, enabled: true, changedAt: "2026-10-13T13:00:00Z", changedBy: "dev@local" };
    let listed = [ TRACKING_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "off" }));
    });
    renderTab();

    expect(await screen.findByText("exam_tracking")).not.toBeNull();
    expect(screen.getByText("Rastreamento de exames (pedido, regulação, prazos e resultado)")).not.toBeNull();
    expect(screen.getByText("modo de prontuário desligado")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar exam_tracking" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "exam_tracking", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "exam_tracking ligada, mas ainda não utilizável — falta: modo de prontuário desligado."
    );
  });

  it("os pré-requisitos do 21a aparecem em português na lista", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ FHIR_OFF, BRIDGE_OFF, LAB_OFF ])));
    renderTab();
    expect(await screen.findByText("exam_fhir_inbound")).not.toBeNull();
    expect(screen.getByText("Entrada de resultados por FHIR (laboratórios)")).not.toBeNull();
    expect(screen.getByText("Solicitar exames pela tela de sistemas externos do PEC")).not.toBeNull();
    expect(screen.getByText("Laboratório simulado (desenvolvimento)")).not.toBeNull();
    expect(screen.getByText("rastreamento de exames (exam_tracking) desligado")).not.toBeNull();
    expect(screen.getByText(
      "rastreamento de exames (exam_tracking) desligado; página para os sistemas externos do PEC (pec_external_view) desligada"
    )).not.toBeNull();
    expect(screen.getByText("entrada de resultados por FHIR (exam_fhir_inbound) desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/_disabled|undefined|null/);
    // Desligado: nenhum aviso de simulado.
    expect(screen.queryByRole("note", { name: "modo do laboratório" })).toBeNull();
  });

  it("laboratório simulado ligado: aviso na aba", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LAB_ON ])));
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do laboratório" })).textContent).toBe(FAKE_LAB_NOTICE);
  });

  it("ligar fake_lab por dois cliques: após o refetch a aba avisa", async () => {
    const user = userEvent.setup();
    let listed = [ LAB_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ LAB_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: LAB_ON } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("fake_lab")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo do laboratório" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar fake_lab" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "fake_lab", enabled: true });
    expect((await screen.findByRole("note", { name: "modo do laboratório" })).textContent).toBe(FAKE_LAB_NOTICE);
  });

  it("catálogo sem fake_lab (produção): nada quebra e nada diz simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...TRACKING_OFF, enabled: true, usable: true, missing: [] },
      { ...FHIR_OFF, enabled: true, usable: true, missing: [] },
      LEDI_OFF
    ])));
    renderTab();
    expect(await screen.findByText("exam_fhir_inbound")).not.toBeNull();
    expect(screen.queryByText("fake_lab")).toBeNull();
    expect(screen.queryByRole("note", { name: "modo do laboratório" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — laboratório municipal (módulo 21b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const LAB_OFF: Feature = {
    key: "municipal_lab", description: "Laboratório municipal: fluxo analítico", enabled: false, usable: false,
    missing: [ "exam_tracking_disabled" ], changedAt: null, changedBy: null
  };
  const HL7_OFF: Feature = {
    key: "lab_hl7_inbound", description: "Entrada HL7 do middleware", enabled: false, usable: false,
    missing: [ "municipal_lab_disabled" ], changedAt: null, changedBy: null
  };
  const MW_OFF: Feature = {
    key: "fake_middleware", description: "Middleware simulado do compose de dev", enabled: false, usable: false,
    missing: [ "lab_hl7_inbound_disabled" ], changedAt: null, changedBy: null
  };
  const MW_ON: Feature = { ...MW_OFF, enabled: true, changedAt: "2026-10-15T13:00:00Z", changedBy: "dev@local" };
  const FAKE_LAB_ON: Feature = {
    key: "fake_lab", description: "Laboratório simulado do compose de dev", enabled: true, usable: true,
    missing: [], changedAt: "2026-10-15T12:00:00Z", changedBy: "dev@local"
  };

  it("municipal_lab pelo mecanismo genérico: nome em português, falta o rastreamento e liga com dois cliques", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...LAB_OFF, enabled: true, changedAt: "2026-10-15T13:00:00Z", changedBy: "dev@local" };
    let listed = [ LAB_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("municipal_lab")).not.toBeNull();
    expect(screen.getByText("Laboratório municipal (requisição, amostra, análise e laudo)")).not.toBeNull();
    expect(screen.getByText("rastreamento de exames (exam_tracking) desligado")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar municipal_lab" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "municipal_lab", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "municipal_lab ligada, mas ainda não utilizável — falta: rastreamento de exames (exam_tracking) desligado."
    );
  });

  it("os pré-requisitos do 21b aparecem em português na lista", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ HL7_OFF, MW_OFF ])));
    renderTab();
    expect(await screen.findByText("lab_hl7_inbound")).not.toBeNull();
    expect(screen.getByText("Entrada de resultados de aparelhos por HL7 (middleware)")).not.toBeNull();
    expect(screen.getByText("Middleware simulado (desenvolvimento)")).not.toBeNull();
    expect(screen.getByText("laboratório municipal (municipal_lab) desligado")).not.toBeNull();
    expect(screen.getByText("entrada de resultados por HL7 (lab_hl7_inbound) desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/_disabled|undefined|null/);
    expect(screen.queryByRole("note", { name: "modo do middleware" })).toBeNull();
  });

  it("ligar fake_middleware por dois cliques: após o refetch a aba avisa", async () => {
    const user = userEvent.setup();
    let listed = [ MW_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ MW_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: MW_ON } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("fake_middleware")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo do middleware" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar fake_middleware" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "fake_middleware", enabled: true });
    expect((await screen.findByRole("note", { name: "modo do middleware" })).textContent).toBe(FAKE_MIDDLEWARE_NOTICE);
  });

  it("desligar fake_middleware: após o refetch o aviso some", async () => {
    const user = userEvent.setup();
    let listed = [ MW_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ MW_OFF ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: MW_OFF } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByRole("note", { name: "modo do middleware" })).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "desligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: desligar fake_middleware" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "fake_middleware", enabled: false });
    await waitFor(() => expect(screen.queryByRole("note", { name: "modo do middleware" })).toBeNull());
  });

  it("laboratório e middleware simulados ligados: dois avisos, cada um com seu nome", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ FAKE_LAB_ON, MW_ON ])));
    renderTab();
    expect((await screen.findByRole("note", { name: "modo do middleware" })).textContent).toBe(FAKE_MIDDLEWARE_NOTICE);
    expect(screen.getByRole("note", { name: "modo do laboratório" }).textContent).toBe(FAKE_LAB_NOTICE);
  });

  it("catálogo sem fake_middleware (produção): nada quebra e nada diz middleware simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...LAB_OFF, enabled: true, usable: true, missing: [] },
      { ...HL7_OFF, enabled: true, usable: true, missing: [] },
      LEDI_OFF
    ])));
    renderTab();
    expect(await screen.findByText("lab_hl7_inbound")).not.toBeNull();
    expect(screen.queryByText("fake_middleware")).toBeNull();
    expect(screen.queryByRole("note", { name: "modo do middleware" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/MIDDLEWARE SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — qualidade e estoque do laboratório (módulo 21c)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const LAB_ON: Feature = {
    key: "municipal_lab", description: "Laboratório municipal: fluxo analítico", enabled: true, usable: true,
    missing: [], changedAt: "2026-10-18T12:00:00Z", changedBy: "dev@local"
  };
  const QC_OFF: Feature = {
    key: "lab_quality_control", description: "Controle de qualidade do laboratório: CIQ e CEQ", enabled: false, usable: false,
    missing: [ "municipal_lab_disabled" ], changedAt: null, changedBy: null
  };
  const INV_OFF: Feature = {
    key: "lab_inventory", description: "Estoque do laboratório: reagentes e insumos com lotes, lote em uso e consumo estimado", enabled: false, usable: false,
    missing: [ "municipal_lab_disabled" ], changedAt: null, changedBy: null
  };
  const QC_ON: Feature = { ...QC_OFF, enabled: true, usable: true, missing: [], changedAt: "2026-10-18T13:00:00Z", changedBy: "dev@local" };
  const INV_ON: Feature = { ...INV_OFF, enabled: true, usable: true, missing: [], changedAt: "2026-10-18T13:00:00Z", changedBy: "dev@local" };
  const MW_ON: Feature = {
    key: "fake_middleware", description: "Middleware simulado do compose de dev", enabled: true, usable: true,
    missing: [], changedAt: "2026-10-18T13:00:00Z", changedBy: "dev@local"
  };

  it("os dois aparecem com nome em português e o pré-requisito do laboratório municipal", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ QC_OFF, INV_OFF ])));
    renderTab();

    expect(await screen.findByText("lab_quality_control")).not.toBeNull();
    expect(screen.getByText("lab_inventory")).not.toBeNull();
    expect(screen.getByText("Controle de qualidade do laboratório (CIQ e CEQ)")).not.toBeNull();
    expect(screen.getByText("Estoque do laboratório")).not.toBeNull();
    expect(screen.getAllByText("laboratório municipal (municipal_lab) desligado")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/_disabled|undefined|null/);
  });

  it("lab_quality_control liga com dois cliques: sem o laboratório, ligada e com o que falta", async () => {
    const user = userEvent.setup();
    const turnedOn: Feature = { ...QC_OFF, enabled: true, changedAt: "2026-10-18T13:00:00Z", changedBy: "dev@local" };
    let listed = [ QC_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ turnedOn ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: turnedOn } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("lab_quality_control")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar lab_quality_control" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "lab_quality_control", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "lab_quality_control ligada, mas ainda não utilizável — falta: laboratório municipal (municipal_lab) desligado."
    );
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
  });

  it("lab_inventory liga com dois cliques: com o laboratório ligado, utilizável", async () => {
    const user = userEvent.setup();
    let listed = [ LAB_ON, INV_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ LAB_ON, INV_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: INV_ON } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("lab_inventory")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar lab_inventory" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "lab_inventory", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe("lab_inventory ligada e utilizável.");
  });

  it("desligar municipal_lab: depois do refetch os dois do 21c dizem o que falta", async () => {
    const user = userEvent.setup();
    const labOff: Feature = { ...LAB_ON, enabled: false, usable: false, missing: [], changedAt: "2026-10-18T14:00:00Z" };
    let listed = [ LAB_ON, QC_ON, INV_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [
          labOff,
          { ...QC_ON, usable: false, missing: [ "municipal_lab_disabled" ] },
          { ...INV_ON, usable: false, missing: [ "municipal_lab_disabled" ] }
        ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: labOff } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("lab_quality_control")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(3);
    await user.click(screen.getAllByRole("button", { name: "desligar" })[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar municipal_lab" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "municipal_lab", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("municipal_lab desligada.");
    await waitFor(() => expect(screen.getAllByText("ligada, falta pré-requisito")).toHaveLength(2));
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(screen.getAllByText("laboratório municipal (municipal_lab) desligado")).toHaveLength(2);
  });

  it("independentes: estoque utilizável com o controle de qualidade desligado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      LAB_ON, { ...QC_OFF, missing: [] }, INV_ON
    ])));
    renderTab();

    expect(await screen.findByText("lab_inventory")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(screen.getByText("desligada")).not.toBeNull();
    // Nenhuma linha diz que falta o controle de qualidade, nem o laboratório.
    expect(screen.queryByText(/municipal_lab\) desligado/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/lab_quality_control_disabled|\(lab_quality_control\) desligad/);
  });

  it("produção: os dois do 21c aparecem e nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LAB_ON, QC_ON, INV_ON ])));
    renderTab();

    expect(await screen.findByText("lab_quality_control")).not.toBeNull();
    expect(screen.getByText("lab_inventory")).not.toBeNull();
    expect(screen.queryByText("fake_middleware")).toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });

  it("código de missing desconhecido aparece cru ao lado do conhecido", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...QC_OFF, enabled: true, missing: [ "municipal_lab_disabled", "lab_instrument_missing" ] }
    ])));
    renderTab();

    expect(await screen.findByText(
      "laboratório municipal (municipal_lab) desligado; lab_instrument_missing"
    )).not.toBeNull();
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("com fake_middleware ligado, o aviso fala do controle de qualidade e do bloqueio", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ LAB_ON, QC_ON, MW_ON ])));
    renderTab();

    const note = await screen.findByRole("note", { name: "modo do middleware" });
    expect(note.textContent).toBe(FAKE_MIDDLEWARE_NOTICE);
    expect(note.textContent).toMatch(/corridas de controle de exemplo/);
    expect(note.textContent).toMatch(/abre bloqueio de liberação/);
  });
});

describe("FeaturesTab — faturamento de procedimentos (módulo 22)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const PB_OFF: Feature = {
    key: "procedure_billing", description: "Faturamento de procedimentos (BPA): procedimentos realizados com crítica SIGTAP e arquivo BPA-I/BPA-C", enabled: false,
    usable: false, missing: [], changedAt: null, changedBy: null
  };
  const PB_ON: Feature = { ...PB_OFF, enabled: true, usable: true, changedAt: "2026-10-21T13:00:00Z", changedBy: "dev@local" };

  async function turnOn(recordMode: string) {
    const user = userEvent.setup();
    let listed = [ PB_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ PB_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: PB_ON } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode }));
    });
    renderTab();
    expect(await screen.findByText("procedure_billing")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar procedure_billing" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "procedure_billing", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe("procedure_billing ligada e utilizável.");
  }

  it("aparece com o nome em português e sem pré-requisito", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ PB_OFF ])));
    renderTab();

    expect(await screen.findByText("procedure_billing")).not.toBeNull();
    expect(screen.getByText("Faturamento de procedimentos (BPA)")).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(screen.getByText("nada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/_disabled|undefined|null/);
  });

  it("liga utilizável com o modo off e com o integrated: o modo não é pré-requisito", async () => {
    await turnOn("off");
    expect(screen.getByText("desligado (off)")).not.toBeNull();
    cleanup();
    fetchMock.mockReset();
    await turnOn("integrated");
    expect(screen.getByText("integrado ao PEC da cidade (integrated)")).not.toBeNull();
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
  });

  it("sem IBGE: ligada, falta o código IBGE, com a frase do módulo 16", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply(
      [ { ...PB_ON, usable: false, missing: [ "ibge_code_missing" ] } ], { profile: { ibgeCode: null } }
    )));
    renderTab();

    expect(await screen.findByText("procedure_billing")).not.toBeNull();
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText("código IBGE não preenchido")).not.toBeNull();
    expect(screen.getByText("não preenchido")).not.toBeNull();
  });

  it("desliga com dois cliques e diz o estado devolvido", async () => {
    const user = userEvent.setup();
    let listed = [ PB_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ { ...PB_OFF, changedAt: "2026-10-21T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("ligada e utilizável")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar procedure_billing" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "procedure_billing", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("procedure_billing desligada.");
    expect(await screen.findByText("desligada")).not.toBeNull();
  });

  it("produção: o interruptor aparece e nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ PB_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("procedure_billing")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });

  it("código de missing desconhecido aparece cru ao lado do conhecido", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...PB_ON, usable: false, missing: [ "ibge_code_missing", "billing_settings_missing" ] }
    ])));
    renderTab();

    expect(await screen.findByText("código IBGE não preenchido; billing_settings_missing")).not.toBeNull();
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });
});

describe("FeaturesTab — linhas de cuidado (módulo 23)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const CL_OFF: Feature = {
    key: "care_lines",
    description: "Linhas de cuidado: catálogo C2–C7, inscrição confirmada, busca ativa e prévia dos indicadores",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const CL_ON: Feature = { ...CL_OFF, enabled: true, usable: true, changedAt: "2026-10-22T13:00:00Z", changedBy: "dev@local" };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ CL_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("care_lines")).not.toBeNull();
    expect(screen.getByText("Linhas de cuidado")).not.toBeNull();
    expect(screen.getByText(CL_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("fixa o fluxo genérico para care_lines: sem clinical_record, ligada, falta o prontuário, com a frase do módulo 19", async () => {
    const user = userEvent.setup();
    const CL_BLOCKED: Feature = { ...CL_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ CL_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ CL_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: CL_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar care_lines" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "care_lines", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();
  });

  it("fixa o fluxo genérico para care_lines: com o prontuário, liga utilizável e desliga com dois cliques", async () => {
    const user = userEvent.setup();
    let listed = [ CL_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        const on = body.variables.enabled === true;
        listed = [ on ? CL_ON : { ...CL_OFF, changedAt: "2026-10-22T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar care_lines" }));
    expect((await screen.findByRole("status")).textContent).toBe("care_lines ligada e utilizável.");
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar care_lines" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "care_lines", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("care_lines desligada.");
  });

  it("fixa que care_lines não é simulada: ligada, não acrescenta aviso; o único é o da chave simulada", async () => {
    const MW_ON_HERE: Feature = {
      key: "fake_middleware", description: "Middleware simulado (desenvolvimento)", enabled: true, usable: true,
      missing: [], changedAt: "2026-10-22T13:00:00Z", changedBy: "dev@local"
    };
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ CL_ON, MW_ON_HERE ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("care_lines")).not.toBeNull();
    const notes = screen.getAllByRole("note");
    expect(notes).toHaveLength(1);
    expect(notes[0].textContent).toBe(FAKE_MIDDLEWARE_NOTICE);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });
});

describe("FeaturesTab — cadastro individual e domiciliar (módulo 24a)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const TR_OFF: Feature = {
    key: "territory_registry", description: "Cadastro territorial: microáreas, domicílios, famílias e cadastro individual com fichas LEDI de cadastro",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const TR_ON: Feature = { ...TR_OFF, enabled: true, usable: true, changedAt: "2026-10-23T13:00:00Z", changedBy: "dev@local" };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ TR_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("territory_registry")).not.toBeNull();
    expect(screen.getByText("Cadastro individual e domiciliar")).not.toBeNull();
    expect(screen.getByText(TR_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("sem clinical_record: ligada, falta o prontuário, com a frase do módulo 19", async () => {
    const user = userEvent.setup();
    const TR_BLOCKED: Feature = { ...TR_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ TR_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ TR_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: TR_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar territory_registry" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "territory_registry", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();
  });

  it("com o prontuário: liga utilizável; desliga com dois cliques; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ TR_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        const on = body.variables.enabled === true;
        listed = [ on ? TR_ON : { ...TR_OFF, changedAt: "2026-10-23T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar territory_registry" }));
    expect((await screen.findByRole("status")).textContent).toBe("territory_registry ligada e utilizável.");
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar territory_registry" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "territory_registry", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("territory_registry desligada.");
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("missing desconhecido aparece cru", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ { ...TR_ON, usable: false, missing: [ "team_kind_missing" ] } ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("team_kind_missing")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined/);
  });

  it("produção: aparece e nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ TR_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("territory_registry")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });

  it("sem IBGE e UF: ligada, falta pré-requisito, com as duas frases", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ { ...TR_ON, usable: false, missing: [ "ibge_code_missing", "uf_missing" ] } ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText(/código IBGE não preenchido/)).not.toBeNull();
    expect(screen.getByText(/UF não preenchida/)).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });
});

describe("FeaturesTab — vigilância epidemiológica (módulo 25)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  // Descrição real do catálogo do api (Platform::Features::CATALOG).
  const SV_OFF: Feature = {
    key: "surveillance",
    description: "Vigilância epidemiológica: notificação compulsória, fila da vigilância, notificação negativa e painel por semana epidemiológica",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const SV_ON: Feature = { ...SV_OFF, enabled: true, usable: true, changedAt: "2026-10-27T13:00:00Z", changedBy: "dev@local" };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ SV_OFF ], { recordMode: "off" })));
    renderTab();

    expect(await screen.findByText("surveillance")).not.toBeNull();
    expect(screen.getByText("Vigilância epidemiológica")).not.toBeNull();
    expect(screen.getByText(SV_OFF.description)).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("liga utilizável sem o prontuário; desliga com dois cliques; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ SV_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? SV_ON : { ...SV_OFF, changedAt: "2026-10-27T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "off" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar surveillance" }));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "surveillance", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe("surveillance ligada e utilizável.");
    // Sem pré-requisito: a coluna "o que falta" diz "nada" e o estado, "ligada e utilizável".
    expect(screen.getByText("nada")).not.toBeNull();
    expect(screen.getByText("ligada e utilizável")).not.toBeNull();

    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar surveillance" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect((await screen.findByRole("status")).textContent).toBe("surveillance desligada.");
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("produção: aparece e nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ SV_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("surveillance")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — regulação municipal (módulo 26a)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const RG_OFF: Feature = {
    key: "care_regulation", description: "Regulação municipal: pedido de regulação na consulta, fila por cor e espera, ofertas e cotas por prestador e convivência com o sistema do estado",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const RG_ON: Feature = { ...RG_OFF, enabled: true, usable: true, changedAt: "2026-10-28T13:00:00Z", changedBy: "dev@local" };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ RG_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("care_regulation")).not.toBeNull();
    expect(screen.getByText("Regulação municipal")).not.toBeNull();
    expect(screen.getByText(RG_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("sem clinical_record: ligada, falta o prontuário, com a frase do módulo 19", async () => {
    const user = userEvent.setup();
    const RG_BLOCKED: Feature = { ...RG_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ RG_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ RG_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: RG_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar care_regulation" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "care_regulation", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
  });

  it("com o prontuário, liga utilizável e desliga com dois cliques; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ RG_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? RG_ON : { ...RG_OFF, changedAt: "2026-10-28T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar care_regulation" }));
    expect((await screen.findByRole("status")).textContent).toBe("care_regulation ligada e utilizável.");
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar care_regulation" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "care_regulation", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("care_regulation desligada.");
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("produção: aparece e nenhum aviso de simulado", async () => {
    const MW_ON_HERE: Feature = {
      key: "fake_middleware", description: "Middleware simulado (desenvolvimento)", enabled: true, usable: true,
      missing: [], changedAt: "2026-10-28T13:00:00Z", changedBy: "dev@local"
    };
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ RG_ON, MW_ON_HERE ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("care_regulation")).not.toBeNull();
    const notes = screen.getAllByRole("note");
    expect(notes).toHaveLength(1);
    expect(notes[0].textContent).toBe(FAKE_MIDDLEWARE_NOTICE);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });
});

describe("FeaturesTab — farmácia e almoxarifado (módulo 27a)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  // Descrição real do catálogo do api (Platform::Features::CATALOG), anotada na Task 0.
  const PH_OFF: Feature = {
    key: "pharmacy",
    description: "Farmácia e almoxarifado: estoque por local com lotes e validade, transferências, inventário e dispensação pela receita",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const PH_ON: Feature = { ...PH_OFF, enabled: true, usable: true, changedAt: "2026-10-29T13:00:00Z", changedBy: "dev@local" };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ PH_OFF ], { recordMode: "off" })));
    renderTab();
    expect(await screen.findByText("pharmacy")).not.toBeNull();
    expect(screen.getByText("Farmácia e almoxarifado")).not.toBeNull();
    expect(screen.getByText(PH_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("sem prontuário: liga utilizável, nada falta; desliga com dois cliques; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ PH_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? PH_ON : { ...PH_OFF, changedAt: "2026-10-29T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "off" }));
    });
    renderTab();
    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar pharmacy" }));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "pharmacy", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe("pharmacy ligada e utilizável.");
    expect(screen.getByText("nada")).not.toBeNull();
    expect(screen.getByText("ligada e utilizável")).not.toBeNull();
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar pharmacy" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "pharmacy", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("pharmacy desligada.");
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("produção: aparece e nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ PH_ON ], { recordMode: "record" })));
    renderTab();
    expect(await screen.findByText("pharmacy")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — saúde bucal (módulo 28)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  // Descrição real do catálogo do api (Platform::Features::CATALOG), anotada na Task 0.
  const DC_OFF: Feature = {
    key: "dental_care",
    description: "Saúde bucal: consulta odontológica com odontograma, plano de tratamento, especialidades do CEO, prótese, ficha LEDI de atendimento odontológico e painéis do CEO e da equipe de saúde bucal",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const DC_ON: Feature = { ...DC_OFF, enabled: true, usable: true, changedAt: "2026-10-30T13:00:00Z", changedBy: "dev@local" };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ DC_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("dental_care")).not.toBeNull();
    expect(screen.getByText("Saúde bucal")).not.toBeNull();
    expect(screen.getByText(DC_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("sem clinical_record: ligada, falta o prontuário, com a frase do módulo 19", async () => {
    const user = userEvent.setup();
    const DC_BLOCKED: Feature = { ...DC_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ DC_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ DC_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: DC_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar dental_care" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "dental_care", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect((await screen.findByRole("status")).textContent).toBe(
      "dental_care ligada, mas ainda não utilizável — falta: prontuário da atenção primária (clinical_record) desligado."
    );
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
  });

  it("com o prontuário, liga utilizável e desliga com dois cliques; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ DC_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? DC_ON : { ...DC_OFF, changedAt: "2026-10-30T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar dental_care" }));
    expect((await screen.findByRole("status")).textContent).toBe("dental_care ligada e utilizável.");
    expect(screen.getByText("nada")).not.toBeNull();
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar dental_care" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "dental_care", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("dental_care desligada.");
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("produção: aparece e nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ DC_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("dental_care")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — sala de vacina (módulo 29)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const VAC_OFF: Feature = {
    key: "vaccination", description: "Sala de vacina: caderneta conferida, registro da dose, estoque de imunobiológicos, cadeia de frio e ESAVI",
    enabled: false, usable: false, missing: [ "record_mode_not_record" ], changedAt: null, changedBy: null
  };
  const SEND_OFF: Feature = {
    key: "rnds_immunization", description: "Envio das doses aplicadas à RNDS (RIA-R 2.0)",
    enabled: false, usable: false, missing: [ "vaccination_disabled", "credential_missing:rnds" ], changedAt: null, changedBy: null
  };

  it("vaccination fora do modo record: ligada, falta o modo, com a frase do 19a", async () => {
    const user = userEvent.setup();
    const VAC_BLOCKED: Feature = { ...VAC_OFF, enabled: true, changedAt: "2026-11-02T13:00:00Z", changedBy: "dev@local" };
    let listed = [ VAC_OFF, SEND_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ VAC_BLOCKED, SEND_OFF ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: VAC_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("Sala de vacina")).not.toBeNull();
    expect(screen.getByText("Envio das vacinas à RNDS (Ministério da Saúde)")).not.toBeNull();
    expect(screen.getByText("sala de vacina (vaccination) desligada; credencial RNDS não cadastrada")).not.toBeNull();
    await user.click(screen.getAllByRole("button", { name: "ligar" })[0]);
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar vaccination" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "vaccination", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "vaccination ligada, mas ainda não utilizável — falta: modo de prontuário diferente de record."
    );
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("com o modo record: liga utilizável e desliga com dois cliques", async () => {
    const user = userEvent.setup();
    const VAC_ON: Feature = { ...VAC_OFF, enabled: true, usable: true, missing: [], changedAt: "2026-11-02T13:00:00Z", changedBy: "dev@local" };
    let listed: Feature[] = [ { ...VAC_OFF, missing: [] } ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? VAC_ON : { ...VAC_OFF, missing: [] } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar vaccination" }));
    expect((await screen.findByRole("status")).textContent).toBe("vaccination ligada e utilizável.");
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar vaccination" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "vaccination", enabled: false });
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });
});

describe("FeaturesTab — RNDS simulada (módulo 29)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const SEND_ON: Feature = {
    key: "rnds_immunization", description: "Envio das doses aplicadas à RNDS (RIA-R 2.0)",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-02T13:00:00Z", changedBy: "dev@local"
  };
  const MOCK_OFF: Feature = {
    key: "rnds_mock", description: "RNDS simulada (desenvolvimento) — envio sem validade",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const MOCK_ON: Feature = { ...MOCK_OFF, enabled: true, usable: true, changedAt: "2026-11-02T14:00:00Z", changedBy: "dev@local" };

  it("ligar rnds_mock por dois cliques: após o refetch a aba avisa", async () => {
    const user = userEvent.setup();
    let listed: Feature[] = [ SEND_ON, MOCK_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ SEND_ON, MOCK_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: MOCK_ON } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("RNDS simulada (desenvolvimento)")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo da RNDS" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar rnds_mock" }));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "rnds_mock", enabled: true });
    expect((await screen.findByRole("note", { name: "modo da RNDS" })).textContent).toBe(RNDS_MOCK_NOTICE);
  });

  it("rnds_mock ligado sem o envio: o aviso aparece", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...SEND_ON, enabled: false, usable: false },
      { ...MOCK_ON, usable: false, missing: [ "rnds_immunization_disabled" ] }
    ])));
    renderTab();
    expect((await screen.findByRole("note", { name: "modo da RNDS" })).textContent).toBe(RNDS_MOCK_NOTICE_IDLE);
    expect(screen.getByText("envio das vacinas à RNDS (rnds_immunization) desligado")).not.toBeNull();
  });

  it("produção: sem rnds_mock, nenhum aviso de RNDS simulada", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ SEND_ON ], { recordMode: "record" })));
    renderTab();
    expect(await screen.findByText("rnds_immunization")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo da RNDS" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/SIMULAD|undefined|null/);
  });
});

describe("FeaturesTab — transporte sanitário e TFD (módulo 30)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const SAN_OFF: Feature = {
    key: "sanitary_transport", description: "Transporte sanitário: frota, motoristas, destinos, viagens com lista de passageiros, séries recorrentes e tela do motorista",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const SAN_ON: Feature = { ...SAN_OFF, enabled: true, usable: true, changedAt: "2026-11-03T13:00:00Z", changedBy: "dev@local" };
  const TFD_OFF: Feature = {
    key: "tfd", description: "Tratamento Fora de Domicílio: laudo, comissão, trechos, ajuda de custo, pagamento registrado, prestação de contas e BPA",
    enabled: false, usable: false, missing: [ "sanitary_transport_disabled", "clinical_record_disabled" ], changedAt: null, changedBy: null
  };
  const TFD_ON: Feature = { ...TFD_OFF, enabled: true, usable: true, missing: [], changedAt: "2026-11-03T13:05:00Z", changedBy: "dev@local" };

  it("tfd sem transporte e sem prontuário: ligada, falta os dois, em português", async () => {
    const user = userEvent.setup();
    const TFD_BLOCKED: Feature = { ...TFD_OFF, enabled: true, changedAt: "2026-11-03T13:00:00Z", changedBy: "dev@local" };
    let listed = [ SAN_OFF, TFD_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ SAN_OFF, TFD_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: TFD_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    expect(await screen.findByText("Transporte sanitário")).not.toBeNull();
    expect(screen.getByText("Tratamento Fora de Domicílio (TFD)")).not.toBeNull();
    await user.click(screen.getAllByRole("button", { name: "ligar" })[1]);
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar tfd" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "tfd", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "tfd ligada, mas ainda não utilizável — falta: transporte sanitário (sanitary_transport) desligado; prontuário da atenção primária (clinical_record) desligado."
    );
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("sanitary_transport em cidade integrated: liga utilizável e desliga com dois cliques", async () => {
    const user = userEvent.setup();
    let listed = [ SAN_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? SAN_ON : SAN_OFF ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar sanitary_transport" }));
    expect((await screen.findByRole("status")).textContent).toBe("sanitary_transport ligada e utilizável.");
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar sanitary_transport" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables).toEqual({ citySlug: "sp", key: "sanitary_transport", enabled: false });
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("desligar sanitary_transport com tfd ligado: só a chave pedida; o tfd fica faltando", async () => {
    const user = userEvent.setup();
    const TFD_ORPHAN: Feature = { ...TFD_ON, usable: false, missing: [ "sanitary_transport_disabled" ] };
    let listed = [ SAN_ON, TFD_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ SAN_OFF, TFD_ORPHAN ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: SAN_OFF } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar sanitary_transport" }));
    await waitFor(() => expect(screen.getByText("transporte sanitário (sanitary_transport) desligado")).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables).toEqual({ citySlug: "sp", key: "sanitary_transport", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
  });
});

describe("FeaturesTab — atenção psicossocial (módulo 31)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const PSY_OFF: Feature = {
    key: "psychosocial_care",
    description: "Atenção psicossocial (CAPS): matrícula, PTS, ações, grupos, acolhimento noturno, RAAS do mês, matriciamento e BPA-C",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const PSY_ON: Feature = { ...PSY_OFF, enabled: true, usable: true, changedAt: "2026-11-04T13:00:00Z", changedBy: "dev@local" };
  const CR_ON: Feature = {
    key: "clinical_record", description: "Prontuário da atenção primária", enabled: true, usable: true,
    missing: [], changedAt: "2026-10-06T13:00:00Z", changedBy: "dev@local"
  };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ PSY_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("psychosocial_care")).not.toBeNull();
    expect(screen.getByText("Atenção psicossocial (CAPS)")).not.toBeNull();
    expect(screen.getByText(PSY_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("psychosocial_care sem prontuário: ligada, falta o prontuário, com a frase do 19b", async () => {
    const user = userEvent.setup();
    const PSY_BLOCKED: Feature = { ...PSY_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ PSY_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ PSY_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: PSY_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar psychosocial_care" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "psychosocial_care", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect((await screen.findByRole("status")).textContent).toBe(
      "psychosocial_care ligada, mas ainda não utilizável — falta: prontuário da atenção primária (clinical_record) desligado."
    );
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("com o prontuário, liga utilizável e desliga com dois cliques; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ PSY_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ body.variables.enabled === true ? PSY_ON : { ...PSY_OFF, changedAt: "2026-11-04T14:00:00Z", changedBy: "dev@local" } ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: listed[0] } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar psychosocial_care" }));
    expect((await screen.findByRole("status")).textContent).toBe("psychosocial_care ligada e utilizável.");
    await user.click(await screen.findByRole("button", { name: "desligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: desligar psychosocial_care" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables)
      .toEqual({ citySlug: "sp", key: "psychosocial_care", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("psychosocial_care desligada.");
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("desligar clinical_record com psychosocial_care ligado: só a chave pedida; o CAPS fica faltando", async () => {
    const user = userEvent.setup();
    const CR_OFF: Feature = { ...CR_ON, enabled: false, usable: false, changedAt: "2026-11-04T15:00:00Z" };
    const PSY_ORPHAN: Feature = { ...PSY_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ CR_ON, PSY_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ CR_OFF, PSY_ORPHAN ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: CR_OFF } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar clinical_record" }));
    await waitFor(() => expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "clinical_record", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
  });

  it("psychosocial_care ligado: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ CR_ON, PSY_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("psychosocial_care")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — urgência e painel da TV (módulo 32a)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const URG_OFF: Feature = {
    key: "urgency_care",
    description: "Urgência (UPA): chegada com senha, paciente não identificado, classificação de risco em 5 cores pelo protocolo da cidade, fila por cor, atendimento médico, desfecho, contrarreferência e BPA",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const URG_ON: Feature = { ...URG_OFF, enabled: true, usable: true, changedAt: "2026-11-05T13:00:00Z", changedBy: "dev@local" };
  const TV_OFF: Feature = {
    key: "waiting_room_display",
    description: "Painel de chamada da sala de espera (UPA e UBS): senha no check-in, local da chamada e TV pareada, sem dado pessoal",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const TV_ON: Feature = { ...TV_OFF, enabled: true, usable: true, changedAt: "2026-11-05T13:05:00Z", changedBy: "dev@local" };
  const CR_ON: Feature = {
    key: "clinical_record", description: "Prontuário da atenção primária", enabled: true, usable: true,
    missing: [], changedAt: "2026-10-06T13:00:00Z", changedBy: "dev@local"
  };

  it("aparecem com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ URG_OFF, TV_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("urgency_care")).not.toBeNull();
    expect(screen.getByText("Urgência e emergência (UPA)")).not.toBeNull();
    expect(screen.getByText(URG_OFF.description)).not.toBeNull();
    expect(screen.getByText("waiting_room_display")).not.toBeNull();
    expect(screen.getByText("Painel de chamada na TV da sala de espera")).not.toBeNull();
    expect(screen.getByText(TV_OFF.description)).not.toBeNull();
    expect(screen.getAllByText("desligada")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("urgency_care sem prontuário: ligada, falta o prontuário, com a frase do 19b", async () => {
    const user = userEvent.setup();
    const URG_BLOCKED: Feature = { ...URG_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ URG_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ URG_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: URG_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar urgency_care" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "urgency_care", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect((await screen.findByRole("status")).textContent).toBe(
      "urgency_care ligada, mas ainda não utilizável — falta: prontuário da atenção primária (clinical_record) desligado."
    );
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("waiting_room_display em cidade integrated: liga utilizável, sem pré-requisito", async () => {
    const user = userEvent.setup();
    let listed = [ TV_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ TV_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: TV_ON } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar waiting_room_display" }));
    expect((await screen.findByRole("status")).textContent).toBe("waiting_room_display ligada e utilizável.");
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "waiting_room_display", enabled: true });
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
  });

  it("com o prontuário, liga a urgência utilizável e desliga com dois cliques; só a chave pedida; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ URG_OFF, TV_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        const urg = body.variables.enabled === true ? URG_ON : { ...URG_OFF, changedAt: "2026-11-05T14:00:00Z", changedBy: "dev@local" };
        listed = [ urg, TV_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: urg } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar urgency_care" }));
    expect((await screen.findByRole("status")).textContent).toBe("urgency_care ligada e utilizável.");
    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar urgency_care" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables)
      .toEqual({ citySlug: "sp", key: "urgency_care", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("urgency_care desligada.");
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("desligar clinical_record com urgency_care ligado: só a chave pedida; a urgência fica faltando, a TV não muda", async () => {
    const user = userEvent.setup();
    const CR_OFF: Feature = { ...CR_ON, enabled: false, usable: false, changedAt: "2026-11-05T15:00:00Z" };
    const URG_ORPHAN: Feature = { ...URG_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ CR_ON, URG_ON, TV_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ CR_OFF, URG_ORPHAN, TV_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: CR_OFF } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar clinical_record" }));
    await waitFor(() => expect(screen.getByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "clinical_record", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(1);
  });

  it("urgência e TV ligadas: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ CR_ON, URG_ON, TV_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("urgency_care")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — baixa de estoque na medicação da UPA (módulo 32b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const DED_OFF: Feature = {
    key: "urgency_stock_deduction",
    description: "Atendimentos da UPA com prescrição de medicação atualizam o estoque",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const DED_ON: Feature = { ...DED_OFF, enabled: true, usable: true, changedAt: "2026-11-10T13:00:00Z", changedBy: "dev@local" };
  const URG_ON: Feature = {
    key: "urgency_care", description: "Urgência (UPA)", enabled: true, usable: true,
    missing: [], changedAt: "2026-11-05T13:00:00Z", changedBy: "dev@local"
  };
  const PH_ON: Feature = {
    key: "pharmacy", description: "Farmácia e almoxarifado", enabled: true, usable: true,
    missing: [], changedAt: "2026-10-30T13:00:00Z", changedBy: "dev@local"
  };

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ DED_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("urgency_stock_deduction")).not.toBeNull();
    expect(screen.getByText("Baixa de estoque na medicação da UPA")).not.toBeNull();
    expect(screen.getByText(DED_OFF.description)).not.toBeNull();
    expect(screen.getByText("desligada")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("com urgência e farmácia, liga utilizável e desliga com dois cliques; só a chave pedida; nada fala em apagar", async () => {
    const user = userEvent.setup();
    let listed = [ URG_ON, PH_ON, DED_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        const ded = body.variables.enabled === true ? DED_ON : { ...DED_OFF, changedAt: "2026-11-10T14:00:00Z", changedBy: "dev@local" };
        listed = [ URG_ON, PH_ON, ded ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: ded } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar urgency_stock_deduction" }));
    expect((await screen.findByRole("status")).textContent).toBe("urgency_stock_deduction ligada e utilizável.");
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "urgency_stock_deduction", enabled: true });
    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[2]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar urgency_stock_deduction" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(2));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[1]).variables)
      .toEqual({ citySlug: "sp", key: "urgency_stock_deduction", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("urgency_stock_deduction desligada.");
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("baixa em cidade integrated: ligada, falta a urgência (e a farmácia), sem a frase do prontuário", async () => {
    const user = userEvent.setup();
    const DED_BLOCKED: Feature = { ...DED_ON, usable: false, missing: [ "urgency_care_disabled", "pharmacy_disabled" ] };
    let listed = [ DED_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ DED_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: DED_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar urgency_stock_deduction" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect((await screen.findByRole("status")).textContent).toBe(
      "urgency_stock_deduction ligada, mas ainda não utilizável — falta: urgência e emergência (urgency_care) desligada; farmácia e almoxarifado (pharmacy) desligada."
    );
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/clinical_record|undefined|apaga|exclu/i);
  });

  it("desligar pharmacy com a baixa ligada: só a chave pedida; a baixa fica faltando a farmácia", async () => {
    const user = userEvent.setup();
    const PH_OFF: Feature = { ...PH_ON, enabled: false, usable: false, changedAt: "2026-11-10T15:00:00Z" };
    const DED_ORPHAN: Feature = { ...DED_ON, usable: false, missing: [ "pharmacy_disabled" ] };
    let listed = [ URG_ON, PH_ON, DED_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ URG_ON, PH_OFF, DED_ORPHAN ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: PH_OFF } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[1]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar pharmacy" }));
    await waitFor(() => expect(screen.getByText("farmácia e almoxarifado (pharmacy) desligada")).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "pharmacy", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(1);
  });

  it("desligar a urgência com a baixa ligada: a baixa mostra só a urgência, nunca a frase do prontuário", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...URG_ON, usable: false, missing: [ "clinical_record_disabled" ] },
      PH_ON,
      { ...DED_ON, usable: false, missing: [ "urgency_care_disabled" ] }
    ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("urgência e emergência (urgency_care) desligada")).not.toBeNull();
    expect(screen.getAllByText("prontuário da atenção primária (clinical_record) desligado")).toHaveLength(1);
    expect(screen.getAllByText("ligada, falta pré-requisito")).toHaveLength(2);
  });

  it("baixa ligada: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ URG_ON, PH_ON, DED_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("urgency_stock_deduction")).not.toBeNull();
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — ouvidoria do SUS (módulo 33)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const OMB_OFF: Feature = {
    key: "ombudsman",
    description: "Ouvidoria do SUS municipal",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const OMB_ON: Feature = { ...OMB_OFF, enabled: true, usable: true, changedAt: "2026-11-11T13:00:00Z", changedBy: "dev@local" };
  const ANON_OFF: Feature = {
    key: "ombudsman_anonymous_web",
    description: "Denúncia anônima sem login no canal do cidadão",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const ANON_ON: Feature = { ...ANON_OFF, enabled: true, usable: true, changedAt: "2026-11-11T13:05:00Z", changedBy: "dev@local" };

  it("aparecem com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ OMB_OFF, ANON_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("ombudsman")).not.toBeNull();
    expect(screen.getByText("Ouvidoria do SUS")).not.toBeNull();
    expect(screen.getByText(OMB_OFF.description)).not.toBeNull();
    expect(screen.getByText("ombudsman_anonymous_web")).not.toBeNull();
    expect(screen.getByText("Denúncia anônima sem login (canal do cidadão)")).not.toBeNull();
    expect(screen.getByText(ANON_OFF.description)).not.toBeNull();
    expect(screen.getAllByText("desligada")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("ombudsman em cidade integrated: liga utilizável, sem pré-requisito", async () => {
    const user = userEvent.setup();
    let listed = [ OMB_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ OMB_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: OMB_ON } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar ombudsman" }));
    expect((await screen.findByRole("status")).textContent).toBe("ombudsman ligada e utilizável.");
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "ombudsman", enabled: true });
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
  });

  it("denúncia anônima sem a ouvidoria: ligada, falta a ouvidoria", async () => {
    const user = userEvent.setup();
    const ANON_BLOCKED: Feature = { ...ANON_ON, usable: false, missing: [ "ombudsman_disabled" ] };
    let listed = [ OMB_OFF, ANON_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ OMB_OFF, ANON_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: ANON_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "ligar" }))[1]);
    await user.click(screen.getByRole("button", { name: "confirmar: ligar ombudsman_anonymous_web" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "ombudsman_anonymous_web", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "ombudsman_anonymous_web ligada, mas ainda não utilizável — falta: ouvidoria do SUS (ombudsman) desligada."
    );
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("desligar ombudsman com a denúncia anônima ligada: só a chave pedida; a denúncia fica faltando a ouvidoria", async () => {
    const user = userEvent.setup();
    const OMB_OFF_NOW: Feature = { ...OMB_OFF, changedAt: "2026-11-11T15:00:00Z", changedBy: "dev@local" };
    const ANON_ORPHAN: Feature = { ...ANON_ON, usable: false, missing: [ "ombudsman_disabled" ] };
    let listed = [ OMB_ON, ANON_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ OMB_OFF_NOW, ANON_ORPHAN ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: OMB_OFF_NOW } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar ombudsman" }));
    await waitFor(() => expect(screen.getByText("ouvidoria do SUS (ombudsman) desligada")).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "ombudsman", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("ombudsman desligada.");
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("ouvidoria e denúncia ligadas: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ OMB_ON, ANON_ON ], { recordMode: "off" })));
    renderTab();

    expect(await screen.findByText("ombudsman_anonymous_web")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — visita domiciliar e atividade coletiva (módulo 24b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const TERRITORY_PHRASE = "cadastro individual e domiciliar (territory_registry) desligado ou incompleto";
  const TR_ON: Feature = {
    key: "territory_registry",
    description: "Cadastro territorial: microáreas, domicílios, famílias e cadastro individual com fichas LEDI de cadastro",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-12T12:00:00Z", changedBy: "dev@local"
  };
  const HV_OFF: Feature = {
    key: "home_visits",
    description: "Folha do dia, ficha LEDI de visita, quem visitar e sincronização do app de campo", // Q24
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const HV_ON: Feature = { ...HV_OFF, enabled: true, usable: true, changedAt: "2026-11-12T13:00:00Z", changedBy: "dev@local" };
  const CA_OFF: Feature = {
    key: "collective_activities",
    description: "Atividade coletiva com ficha LEDI, sem PSE",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null
  };
  const CA_ON: Feature = { ...CA_OFF, enabled: true, usable: true, changedAt: "2026-11-12T13:05:00Z", changedBy: "dev@local" };

  it("aparecem com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ HV_OFF, CA_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("home_visits")).not.toBeNull();
    expect(screen.getByText("Visita domiciliar e territorial")).not.toBeNull();
    expect(screen.getByText(HV_OFF.description)).not.toBeNull();
    expect(screen.getByText("collective_activities")).not.toBeNull();
    expect(screen.getByText("Atividade coletiva")).not.toBeNull();
    expect(screen.getByText(CA_OFF.description)).not.toBeNull();
    expect(screen.getAllByText("desligada")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("home_visits com o cadastro territorial utilizável: liga utilizável", async () => {
    const user = userEvent.setup();
    let listed = [ TR_ON, HV_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ TR_ON, HV_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: HV_ON } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar home_visits" }));
    expect((await screen.findByRole("status")).textContent).toBe("home_visits ligada e utilizável.");
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "home_visits", enabled: true });
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
  });

  it("home_visits sem o cadastro territorial: ligada, falta o cadastro", async () => {
    const user = userEvent.setup();
    const HV_BLOCKED: Feature = { ...HV_ON, usable: false, missing: [ "territory_registry_disabled" ] };
    let listed = [ HV_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ HV_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: HV_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar home_visits" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "home_visits", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      `home_visits ligada, mas ainda não utilizável — falta: ${TERRITORY_PHRASE}.`
    );
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("desligar territory_registry com home_visits ligada: só a chave pedida; a visita fica faltando o cadastro", async () => {
    const user = userEvent.setup();
    const TR_OFF_NOW: Feature = { ...TR_ON, enabled: false, usable: false, changedAt: "2026-11-12T15:00:00Z" };
    const HV_ORPHAN: Feature = { ...HV_ON, usable: false, missing: [ "territory_registry_disabled" ] };
    let listed = [ TR_ON, HV_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ TR_OFF_NOW, HV_ORPHAN ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: TR_OFF_NOW } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar territory_registry" }));
    await waitFor(() => expect(screen.getByText(TERRITORY_PHRASE)).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "territory_registry", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("territory_registry desligada.");
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("collective_activities em cidade integrated: falta o prontuário, não o cadastro territorial", async () => {
    const user = userEvent.setup();
    const CA_BLOCKED: Feature = { ...CA_ON, usable: false, missing: [ "clinical_record_disabled" ] };
    let listed = [ CA_OFF ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ CA_BLOCKED ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: CA_BLOCKED } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "integrated" }));
    });
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar collective_activities" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "collective_activities ligada, mas ainda não utilizável — falta: prontuário da atenção primária (clinical_record) desligado."
    );
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "collective_activities", enabled: true });
    expect(screen.queryByText(TERRITORY_PHRASE)).toBeNull();
  });

  it("desligar home_visits não mexe em collective_activities", async () => {
    const user = userEvent.setup();
    const HV_OFF_NOW: Feature = { ...HV_OFF, changedAt: "2026-11-12T16:00:00Z", changedBy: "dev@local" };
    let listed = [ HV_ON, CA_ON ];
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = [ HV_OFF_NOW, CA_ON ];
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: HV_OFF_NOW } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar home_visits" }));
    expect((await screen.findByRole("status")).textContent).toBe("home_visits desligada.");
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "home_visits", enabled: false });
    await waitFor(() => expect(screen.getAllByText("ligada e utilizável")).toHaveLength(1));
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("visita e atividade ligadas: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ HV_ON, CA_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("collective_activities")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — vigilância ambiental de endemias (módulo 35a)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const HOME_VISITS_PHRASE = "visita domiciliar e territorial (home_visits) desligada ou incompleta";
  const HV_ON: Feature = { key: "home_visits", description: "Folha do dia, ficha LEDI de visita, quem visitar e sincronização do app de campo",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-16T12:00:00Z", changedBy: "dev@local" };
  const VC_OFF: Feature = { key: "vector_control",
    description: "Boletim do agente na visita, quarteirões, ciclos, ovitrampas, LIRAa e bloqueio de transmissão", // Q12
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const VC_ON: Feature = { ...VC_OFF, enabled: true, usable: true, changedAt: "2026-11-16T13:00:00Z", changedBy: "dev@local" };
  const VC_BLOCKED: Feature = { ...VC_ON, usable: false, missing: [ "home_visits_disabled" ] };

  function mockWithMutation(initial: Feature[], after: Feature[], requested: Feature) {
    let listed = initial;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = after;
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: requested } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
  }

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ VC_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("vector_control")).not.toBeNull();
    expect(screen.getByText("Vigilância ambiental (endemias)")).not.toBeNull();
    expect(screen.getByText(VC_OFF.description)).not.toBeNull();
    expect(screen.getAllByText("desligada")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("com a visita utilizável: liga utilizável", async () => {
    const user = userEvent.setup();
    mockWithMutation([ HV_ON, VC_OFF ], [ HV_ON, VC_ON ], VC_ON);
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar vector_control" }));
    expect((await screen.findByRole("status")).textContent).toBe("vector_control ligada e utilizável.");
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "vector_control", enabled: true });
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
  });

  it("sem a visita: ligada, falta a visita", async () => {
    const user = userEvent.setup();
    mockWithMutation([ VC_OFF ], [ VC_BLOCKED ], VC_BLOCKED);
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar vector_control" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "vector_control", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      `vector_control ligada, mas ainda não utilizável — falta: ${HOME_VISITS_PHRASE}.`
    );
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("desligar home_visits com vector_control ligada: só a chave pedida; a vigilância fica faltando a visita", async () => {
    const user = userEvent.setup();
    const HV_OFF_NOW: Feature = { ...HV_ON, enabled: false, usable: false, changedAt: "2026-11-16T15:00:00Z" };
    mockWithMutation([ HV_ON, VC_ON ], [ HV_OFF_NOW, VC_BLOCKED ], HV_OFF_NOW);
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar home_visits" }));
    await waitFor(() => expect(screen.getByText(HOME_VISITS_PHRASE)).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "home_visits", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("home_visits desligada.");
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("visita ligada sem o cadastro: a vigilância mostra só a frase da visita", async () => {
    const HV_NO_REGISTRY: Feature = { ...HV_ON, usable: false, missing: [ "territory_registry_disabled" ] };
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ HV_NO_REGISTRY, VC_BLOCKED ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("vector_control")).not.toBeNull();
    expect(screen.getAllByText("ligada, falta pré-requisito")).toHaveLength(2);
    expect(screen.getByText(HOME_VISITS_PHRASE)).not.toBeNull();
    expect(screen.getByText("cadastro individual e domiciliar (territory_registry) desligado ou incompleto")).not.toBeNull();
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(0);
  });

  it("vigilância ligada: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ HV_ON, VC_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("vector_control")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — centro de zoonoses (módulo 35b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const REGISTRY_PHRASE = "cadastro individual e domiciliar (territory_registry) desligado ou incompleto";
  const TR_ON: Feature = { key: "territory_registry",
    description: "Cadastro territorial: microáreas, domicílios, famílias e cadastro individual com fichas LEDI de cadastro",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-23T12:00:00Z", changedBy: "dev@local" };
  const VC_OFF: Feature = { key: "vector_control",
    description: "Boletim do agente na visita, quarteirões, ciclos, ovitrampas, LIRAa e bloqueio de transmissão",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const ZO_OFF: Feature = { key: "zoonoses",
    description: "Animal com tutor, vacinação antirrábica, demandas da ouvidoria, observação do agressor, leishmaniose canina e canil", // Q27
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const ZO_ON: Feature = { ...ZO_OFF, enabled: true, usable: true, changedAt: "2026-11-23T13:00:00Z", changedBy: "dev@local" };
  const ZO_BLOCKED: Feature = { ...ZO_ON, usable: false, missing: [ "territory_registry_disabled" ] };

  function mockWithMutation(initial: Feature[], after: Feature[], requested: Feature) {
    let listed = initial;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = after;
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: requested } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
  }

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ ZO_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("zoonoses")).not.toBeNull();
    expect(screen.getByText("Centro de zoonoses")).not.toBeNull();
    expect(screen.getByText(ZO_OFF.description)).not.toBeNull();
    expect(screen.getAllByText("desligada")).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("com o cadastro utilizável: liga utilizável", async () => {
    const user = userEvent.setup();
    mockWithMutation([ TR_ON, ZO_OFF ], [ TR_ON, ZO_ON ], ZO_ON);
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar zoonoses" }));
    expect((await screen.findByRole("status")).textContent).toBe("zoonoses ligada e utilizável.");
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "zoonoses", enabled: true });
    expect(screen.queryByText("ligada, falta pré-requisito")).toBeNull();
  });

  it("sem o cadastro: ligada, falta o cadastro", async () => {
    const user = userEvent.setup();
    mockWithMutation([ ZO_OFF ], [ ZO_BLOCKED ], ZO_BLOCKED);
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar zoonoses" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "zoonoses", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      `zoonoses ligada, mas ainda não utilizável — falta: ${REGISTRY_PHRASE}.`
    );
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|apaga|exclu/i);
  });

  it("desligar territory_registry com zoonoses ligada: só a chave pedida; o zoonoses fica faltando o cadastro", async () => {
    const user = userEvent.setup();
    const TR_OFF_NOW: Feature = { ...TR_ON, enabled: false, usable: false, changedAt: "2026-11-23T15:00:00Z" };
    mockWithMutation([ TR_ON, ZO_ON ], [ TR_OFF_NOW, ZO_BLOCKED ], TR_OFF_NOW);
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar territory_registry" }));
    await waitFor(() => expect(screen.getByText(REGISTRY_PHRASE)).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "territory_registry", enabled: false });
    expect((await screen.findByRole("status")).textContent).toBe("territory_registry desligada.");
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("sem cascata com a vigilância: vector_control desligada não bloqueia; desligar zoonoses manda só zoonoses", async () => {
    const user = userEvent.setup();
    const ZO_OFF_NOW: Feature = { ...ZO_OFF, changedAt: "2026-11-23T16:00:00Z", changedBy: "dev@local" };
    mockWithMutation([ TR_ON, VC_OFF, ZO_ON ], [ TR_ON, VC_OFF, ZO_OFF_NOW ], ZO_OFF_NOW);
    renderTab();

    const buttons = await screen.findAllByRole("button", { name: "desligar" });
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(screen.getAllByText("desligada")).toHaveLength(1);
    await user.click(buttons[1]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar zoonoses" }));
    expect((await screen.findByRole("status")).textContent).toBe("zoonoses desligada.");
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "zoonoses", enabled: false });
    await waitFor(() => expect(screen.getAllByText("desligada")).toHaveLength(2));
    expect(screen.getByText("Vigilância ambiental (endemias)")).not.toBeNull();
  });

  it("zoonoses ligada: nenhum aviso de simulado", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ TR_ON, ZO_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("zoonoses")).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(2);
    expect(screen.queryAllByRole("note")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/SIMULADO|undefined|null/);
  });
});

describe("FeaturesTab — envio à BNAFAR (módulo 27b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const OFF = { enabled: false, usable: false, missing: [] as string[], changedAt: null, changedBy: null };
  const ON = { enabled: true, usable: true, missing: [] as string[], changedAt: "2026-11-24T12:00:00Z", changedBy: "dev@local" };
  const BN_OFF: Feature = { key: "bnafar", description: "Envio diário da posição de estoque e das saídas ao SI-BNAFAR", ...OFF };
  const BN_ON: Feature = { ...BN_OFF, ...ON };
  const BN_BLOCKED: Feature = { ...BN_ON, usable: false, missing: [ "credential_missing:bnafar" ] };
  const MED_OFF: Feature = { key: "bnafar_medications", description: "BNAFAR: medicamentos da farmácia", ...OFF };
  const MED_ON: Feature = { ...MED_OFF, ...ON };
  const MED_BLOCKED: Feature = { ...MED_ON, usable: false, missing: [ "bnafar_disabled" ] };
  const VEC_OFF: Feature = { key: "bnafar_vector_supplies", description: "BNAFAR: produtos de endemias e zoonoses", ...OFF };
  const VEC_BLOCKED: Feature = { ...VEC_OFF, enabled: true, usable: false, missing: [ "vector_supplies_disabled" ] };
  const VAC_OFF: Feature = { key: "bnafar_vaccines", description: "BNAFAR: vacinas e rede de frio", ...OFF };
  const MOCK_OFF: Feature = { key: "bnafar_mock", description: "BNAFAR simulado — envio sem validade", ...OFF };
  const MOCK_ON: Feature = { ...MOCK_OFF, ...ON };

  function mockWithMutation(initial: Feature[], after: Feature[], requested: Feature) {
    let listed = initial;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = after;
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: requested } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
  }

  it("as cinco chaves com nome e descrição do api", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(featuresReply([ BN_OFF, MED_OFF, VEC_OFF, VAC_OFF, MOCK_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("bnafar_vector_supplies")).not.toBeNull();
    for (const label of [ "Envio à BNAFAR", "BNAFAR: medicamentos", "BNAFAR: endemias e zoonoses", "BNAFAR: vacinas", "BNAFAR simulado" ]) {
      expect(screen.getByText(label)).not.toBeNull();
    }
    for (const f of [ BN_OFF, MED_OFF, VEC_OFF, VAC_OFF, MOCK_OFF ]) {
      expect(screen.getByText(f.description)).not.toBeNull();
    }
    expect(screen.getAllByText("desligada")).toHaveLength(5);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("ligar bnafar sem credencial: ligada, falta a credencial", async () => {
    const user = userEvent.setup();
    mockWithMutation([ BN_OFF ], [ BN_BLOCKED ], BN_BLOCKED);
    renderTab();

    await user.click(await screen.findByRole("button", { name: "ligar" }));
    await user.click(screen.getByRole("button", { name: "confirmar: ligar bnafar" }));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "bnafar", enabled: true });
    expect((await screen.findByRole("status")).textContent).toBe(
      "bnafar ligada, mas ainda não utilizável — falta: credencial BNAFAR não cadastrada para o ambiente em uso (o administrador da cidade grava no dashboard)."
    );
  });

  it("desligar bnafar não desliga os domínios", async () => {
    const user = userEvent.setup();
    const BN_OFF_NOW: Feature = { ...BN_ON, enabled: false, usable: false };
    mockWithMutation([ BN_ON, MED_ON ], [ BN_OFF_NOW, MED_BLOCKED ], BN_OFF_NOW);
    renderTab();

    await user.click((await screen.findAllByRole("button", { name: "desligar" }))[0]);
    await user.click(screen.getByRole("button", { name: "confirmar: desligar bnafar" }));
    await waitFor(() => expect(screen.getByText("envio à BNAFAR (bnafar) desligado")).not.toBeNull());
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "bnafar", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.queryByText("ligada e utilizável")).toBeNull();
  });

  it("endemias e zoonoses sem nenhum dos dois domínios", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ BN_ON, VEC_BLOCKED ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("bnafar_vector_supplies")).not.toBeNull();
    expect(screen.getByText("vigilância ambiental (vector_control) e centro de zoonoses (zoonoses) desligados ou incompletos")).not.toBeNull();
  });

  it("bnafar_mock ligado sem o bnafar: a frase de bnafar_disabled", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply(
      [ BN_OFF, { ...MOCK_ON, usable: false, missing: [ "bnafar_disabled" ] } ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("bnafar_mock")).not.toBeNull();
    expect(screen.getByText("envio à BNAFAR (bnafar) desligado")).not.toBeNull();
  });

  it("simulado ligado: o aviso da BNAFAR", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ BN_ON, MOCK_ON ], { recordMode: "record" })));
    renderTab();

    expect((await screen.findByRole("note", { name: "modo da BNAFAR" })).textContent).toBe(BNAFAR_MOCK_NOTICE);
  });

  it("simulado desligado: nenhum aviso", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(featuresReply([ BN_ON, { ...MOCK_ON, enabled: false } ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("bnafar_mock")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo da BNAFAR" })).toBeNull();
  });

  it("missing desconhecido cru, sem aviso da BNAFAR", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply(
      [ { ...BN_ON, usable: false, missing: [ "bnafar_catalog_missing" ] } ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("bnafar_catalog_missing")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo da BNAFAR" })).toBeNull();
  });
});

describe("FeaturesTab — envio da regulação à RNDS (módulo 26c)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const RG_ON: Feature = { key: "care_regulation",
    description: "Regulação municipal: pedido de regulação na consulta, fila por cor e espera, ofertas e cotas por prestador e convivência com o sistema do estado",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-27T12:00:00Z", changedBy: "dev@local" };
  const RR_OFF: Feature = { key: "rnds_regulation", description: "Envio da regulação à RNDS",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const RR_ON: Feature = { ...RR_OFF, enabled: true, usable: true, changedAt: "2026-11-27T13:00:00Z", changedBy: "dev@local" };
  const RR_BLOCKED: Feature = { ...RR_ON, usable: false, missing: [ "credential_missing:rnds_regulation", "uf_missing" ] };
  const VAC_OFF: Feature = { key: "rnds_immunization", description: "Envio das doses aplicadas à RNDS (RIA-R 2.0)",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const VAC_ON: Feature = { ...VAC_OFF, enabled: true, usable: true, changedAt: "2026-11-27T11:00:00Z", changedBy: "dev@local" };
  const MOCK_ON: Feature = { key: "rnds_mock", description: "RNDS simulada (desenvolvimento) — envio sem validade",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-27T11:30:00Z", changedBy: "dev@local" };
  const MOCK_BLOCKED: Feature = { ...MOCK_ON, usable: false, missing: [ "rnds_sending_disabled" ] };

  function mockWithMutation(initial: Feature[], after: Feature[], requested: Feature) {
    let listed = initial;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = after;
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: requested } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
  }

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ RG_ON, RR_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("rnds_regulation")).not.toBeNull();
    expect(screen.getAllByText("Envio da regulação à RNDS").length).toBeGreaterThan(0);
    expect(screen.getByText(RR_OFF.description, { selector: "p, div, span" })).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("ligar a regulação sem credencial e sem UF: as duas frases", async () => {
    const user = userEvent.setup();
    mockWithMutation([ RG_ON, RR_OFF ], [ RG_ON, RR_BLOCKED ], RR_BLOCKED);
    renderTab();

    await screen.findByText("rnds_regulation");
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar rnds_regulation" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "rnds_regulation", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText(
      "credencial RNDS da regulação não cadastrada (o administrador da cidade grava no dashboard); UF não preenchida"
    )).not.toBeNull();
    expect(screen.getAllByText("ligada e utilizável")).toHaveLength(1); // só care_regulation
  });

  it("sem a regulação municipal: a frase do 26a", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...RR_ON, usable: false, missing: [ "care_regulation_disabled" ] }
    ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("regulação municipal (care_regulation) desligada ou incompleta")).not.toBeNull();
  });

  it("desligar a regulação deixa o simulado ligado, com o motivo e o aviso de nada enviado", async () => {
    const user = userEvent.setup();
    const RR_OFF_NOW: Feature = { ...RR_OFF, changedAt: "2026-11-27T15:00:00Z", changedBy: "dev@local" };
    mockWithMutation([ VAC_OFF, RR_ON, MOCK_ON ], [ VAC_OFF, RR_OFF_NOW, MOCK_BLOCKED ], RR_OFF_NOW);
    renderTab();

    const row = (await screen.findByText("rnds_regulation")).closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: "desligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: desligar rnds_regulation" }));
    expect(await screen.findByText("ligue antes um dos envios à RNDS (vacina ou regulação)")).not.toBeNull();
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "rnds_regulation", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect((await screen.findByRole("note", { name: "modo da RNDS" })).textContent).toBe(RNDS_MOCK_NOTICE_IDLE);
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("simulado: o aviso cita só os envios ligados", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ VAC_OFF, RR_ON, MOCK_ON ], { recordMode: "record" })));
    const first = renderTab();
    const note = await screen.findByRole("note", { name: "modo da RNDS" });
    expect(note.textContent).toBe(RNDS_MOCK_NOTICE_REGULATION);
    expect(note.textContent).not.toMatch(/vacina/);
    first.unmount();

    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ VAC_ON, RR_ON, MOCK_ON ], { recordMode: "record" })));
    renderTab();
    expect((await screen.findByRole("note", { name: "modo da RNDS" })).textContent).toBe(RNDS_MOCK_NOTICE_BOTH);
  });

  it("api sem o 26c: a frase antiga e nenhuma chave nova", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      VAC_OFF, { ...MOCK_ON, usable: false, missing: [ "rnds_immunization_disabled" ] }
    ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("envio das vacinas à RNDS (rnds_immunization) desligado")).not.toBeNull();
    expect(screen.queryByText("rnds_regulation")).toBeNull();
    expect(screen.getByRole("note", { name: "modo da RNDS" }).textContent).toBe(RNDS_MOCK_NOTICE_IDLE);
  });

  it("missing desconhecido da regulação aparece cru", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...RR_ON, usable: false, missing: [ "rira_profile_missing" ] }
    ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("rira_profile_missing")).not.toBeNull();
  });

  it("produção: sem rnds_mock, a regulação aparece e nenhum aviso", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ RG_ON, RR_ON ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("rnds_regulation")).not.toBeNull();
    expect(screen.queryByRole("note", { name: "modo da RNDS" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/SIMULAD/);
  });
});

describe("FeaturesTab — insumos na farmácia (módulo 27)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const SUP_OFF: Feature = { key: "pharmacy_supplies", description: "Insumos na farmácia",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const SUP_ON: Feature = { ...SUP_OFF, enabled: true, usable: true, changedAt: "2026-11-29T12:00:00Z", changedBy: "dev@local" };
  const SUP_BLOCKED: Feature = { ...SUP_ON, usable: false, missing: [ "pharmacy_disabled" ] };
  const PROG_OFF: Feature = { key: "supply_programs", description: "Programas de insumos (diabetes e estomia)",
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const PROG_ON: Feature = { ...PROG_OFF, enabled: true, usable: true, changedAt: "2026-11-29T13:00:00Z", changedBy: "dev@local" };
  const PROG_BLOCKED: Feature = { ...PROG_ON, usable: false, missing: [ "pharmacy_supplies_disabled" ] };
  const PROG_NO_RECORD: Feature = { ...PROG_ON, usable: false, missing: [ "clinical_record_disabled" ] };

  function mockWithMutation(initial: Feature[], after: Feature[], requested: Feature) {
    let listed = initial;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = after;
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: requested } } }));
      }
      return Promise.resolve(featuresReply(listed, { recordMode: "record" }));
    });
  }

  it("as duas chaves com nome e descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ SUP_OFF, PROG_OFF ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("pharmacy_supplies")).not.toBeNull();
    expect(screen.getByText("supply_programs")).not.toBeNull();
    // a descrição do api é igual ao rótulo: cada texto aparece na chave e na coluna de descrição
    expect(screen.getAllByText("Insumos na farmácia")).toHaveLength(2);
    expect(screen.getAllByText("Programas de insumos (diabetes e estomia)")).toHaveLength(2);
    expect(screen.getAllByText("desligada")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("ligar os insumos sem a farmácia: ligada, falta a farmácia", async () => {
    const user = userEvent.setup();
    mockWithMutation([ SUP_OFF ], [ SUP_BLOCKED ], SUP_BLOCKED);
    renderTab();

    await screen.findByText("pharmacy_supplies");
    await user.click(screen.getByRole("button", { name: "ligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar pharmacy_supplies" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "pharmacy_supplies", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText("farmácia e almoxarifado (pharmacy) desligada")).not.toBeNull();
  });

  it("desligar os insumos não desliga os programas", async () => {
    const user = userEvent.setup();
    const SUP_OFF_NOW: Feature = { ...SUP_ON, enabled: false, usable: false };
    mockWithMutation([ SUP_ON, PROG_ON ], [ SUP_OFF_NOW, PROG_BLOCKED ], SUP_OFF_NOW);
    renderTab();

    const row = (await screen.findByText("pharmacy_supplies")).closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: "desligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: desligar pharmacy_supplies" }));
    expect(await screen.findByText("insumos na farmácia (pharmacy_supplies) desligados")).not.toBeNull();
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "pharmacy_supplies", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
  });

  it("programas sem prontuário", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ SUP_ON, PROG_NO_RECORD ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("prontuário da atenção primária (clinical_record) desligado")).not.toBeNull();
  });

  it("missing desconhecido aparece cru", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...PROG_ON, usable: false, missing: [ "supply_catalog_missing" ] }
    ], { recordMode: "record" })));
    renderTab();

    expect(await screen.findByText("supply_catalog_missing")).not.toBeNull();
  });
});

describe("FeaturesTab — regulação por laudo (módulo 26b)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());

  const SIGTAP = "SIGTAP da competência incompleta — falta o financiamento (o operador carrega a tabela completa do DATASUS no api)";
  const REG = "regulação municipal (care_regulation) desligada ou incompleta";
  const APAC_LABEL = "Regulação por laudo (APAC, OCI e AIH)";
  const APAC_DESC = "Laudo, numeração da faixa da SES, teto do prestador e remessa da APAC, da OCI e do laudo de AIH";

  const RG_ON: Feature = { key: "care_regulation",
    description: "Regulação municipal: pedido de regulação na consulta, fila por cor e espera, ofertas e cotas por prestador e convivência com o sistema do estado",
    enabled: true, usable: true, missing: [], changedAt: "2026-11-27T12:00:00Z", changedBy: "dev@local" };
  const RG_OFF: Feature = { ...RG_ON, enabled: false, usable: false };
  const APAC_OFF: Feature = { key: "care_regulation_apac", description: APAC_DESC,
    enabled: false, usable: false, missing: [], changedAt: null, changedBy: null };
  const APAC_ON: Feature = { ...APAC_OFF, enabled: true, usable: true, changedAt: "2026-11-30T12:00:00Z", changedBy: "dev@local" };
  const APAC_NO_SIGTAP: Feature = { ...APAC_ON, usable: false, missing: [ "sigtap_billing_data_missing" ] };

  function mockWithMutation(initial: Feature[], after: Feature[], requested: Feature) {
    let listed = initial;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetCityFeature")) {
        listed = after;
        return Promise.resolve(reply(200, { data: { setCityFeature: { ok: true, errors: [], feature: requested } } }));
      }
      return Promise.resolve(featuresReply(listed));
    });
  }

  it("aparece com o nome em português e a descrição do api", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ RG_ON, APAC_OFF ])));
    renderTab();

    expect(await screen.findByText("care_regulation_apac")).not.toBeNull();
    expect(screen.getByText(APAC_LABEL)).not.toBeNull();
    expect(screen.getByText(APAC_DESC)).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("ligar sem a SIGTAP completa: a frase do financiamento", async () => {
    const user = userEvent.setup();
    mockWithMutation([ RG_ON, APAC_OFF ], [ RG_ON, APAC_NO_SIGTAP ], APAC_NO_SIGTAP);
    renderTab();

    const row = (await screen.findByText("care_regulation_apac")).closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: "ligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: ligar care_regulation_apac" }));
    await waitFor(() => expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1));
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "care_regulation_apac", enabled: true });
    expect(await screen.findByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(screen.getByText(SIGTAP)).not.toBeNull();
    // a linha da regulação segue utilizável: a asserção vale só para a linha do 26b
    const apacRow = screen.getByText("care_regulation_apac").closest("tr") as HTMLElement;
    expect(within(apacRow).queryByText("ligada e utilizável")).toBeNull();
  });

  it("desligar a regulação deixa o 26b ligado, com o motivo", async () => {
    const user = userEvent.setup();
    const RG_OFF_NOW: Feature = { ...RG_OFF, changedAt: "2026-11-30T13:00:00Z", changedBy: "dev@local" };
    mockWithMutation([ RG_ON, APAC_ON ], [ RG_OFF_NOW, { ...APAC_ON, usable: false, missing: [ "care_regulation_disabled" ] } ], RG_OFF_NOW);
    renderTab();

    const row = (await screen.findByText("care_regulation")).closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: "desligar" }));
    await user.click(await screen.findByRole("button", { name: "confirmar: desligar care_regulation" }));
    expect(await screen.findByText(REG)).not.toBeNull();
    expect(calls(fetchMock, "mutation SetCityFeature")).toHaveLength(1);
    expect(bodyOf(calls(fetchMock, "mutation SetCityFeature")[0]).variables)
      .toEqual({ citySlug: "sp", key: "care_regulation", enabled: false });
    expect(screen.getByText("ligada, falta pré-requisito")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/apaga|exclu/i);
  });

  it("sem regulação e sem SIGTAP: as duas frases", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      RG_OFF, { ...APAC_ON, usable: false, missing: [ "care_regulation_disabled", "sigtap_billing_data_missing" ] }
    ])));
    renderTab();

    expect(await screen.findByText(`${REG}; ${SIGTAP}`)).not.toBeNull();
  });

  it("api sem o 26b: nenhuma chave nova", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([ RG_ON ])));
    renderTab();

    expect(await screen.findByText("care_regulation")).not.toBeNull();
    expect(screen.queryByText("care_regulation_apac")).toBeNull();
    expect(screen.getByText("Regulação municipal")).not.toBeNull();
  });

  it("missing desconhecido do 26b aparece cru", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(featuresReply([
      { ...APAC_ON, usable: false, missing: [ "sigtap_compatibility_missing" ] }
    ])));
    renderTab();

    expect(await screen.findByText("sigtap_compatibility_missing")).not.toBeNull();
  });
});
