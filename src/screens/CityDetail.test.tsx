import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { CityDetail } from "./CityDetail";

afterEach(cleanup);

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function bodyOf(call: unknown[]): { query: string; variables: Record<string, unknown> } {
  return JSON.parse((call[1] as RequestInit).body as string);
}

function operationCalls(fetchMock: ReturnType<typeof vi.fn>, operation: string) {
  return fetchMock.mock.calls.filter((call) => bodyOf(call).query.includes(`query ${operation}`));
}

const HEADER_REPLY = reply(200, {
  data: {
    city: {
      slug: "sp",
      name: "São Paulo",
      uf: "SP",
      status: "ACTIVE",
      schemaVersion: "12",
      schemaBehind: false,
      createdAt: "2026-01-01T00:00:00Z",
      channel: { phoneNumberId: "pn-1", wabaId: "waba-1", displayPhoneNumber: "+55 11 90000-0000", active: true }
    }
  }
});

function renderDetail(onBack: () => void = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return render(<CityDetail slug="sp" onBack={onBack} />, { wrapper });
}

describe("CityDetail", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("o cabeçalho não estoura a largura do celular: coluna minmax(0, 1fr) e quebra de texto longo nos <dd>", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(HEADER_REPLY.clone()));
    renderDetail();

    const dd = (await screen.findByText("sp")).closest("dd") as HTMLElement;
    const dl = dd.closest("dl") as HTMLElement;
    expect(dl.style.gridTemplateColumns).toBe("max-content minmax(0, 1fr)");
    expect(dl.style.overflowWrap).toBe("anywhere");
    const channelDl = screen.getByText("+55 11 90000-0000").closest("dl") as HTMLElement;
    expect(channelDl.style.gridTemplateColumns).toBe("max-content minmax(0, 1fr)");
    expect(channelDl.style.overflowWrap).toBe("anywhere");
  });

  it("a aba Contas mostra o rótulo do papel; papel desconhecido aparece cru", async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string);
      if (body.query.includes("query CityAccounts")) {
        return Promise.resolve(reply(200, { data: { city: { slug: "sp", accounts: [
          { login: "vet1", roles: [ "zoonoses_team", "endemic_coordinator" ], active: true, mfaEnrolled: true },
          { login: "new1", roles: [ "future_role" ], active: true, mfaEnrolled: false }
        ] } } }));
      }
      return Promise.resolve(HEADER_REPLY.clone());
    });
    renderDetail();

    await userEvent.setup().click(await screen.findByRole("button", { name: "Contas" }));
    expect(await screen.findByText("Equipe de zoonoses, Coordenação de vigilância ambiental")).not.toBeNull();
    expect(screen.getByText("future_role")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/zoonoses_team|endemic_coordinator|undefined|null/);
  });

  it("carrega só o topo (plataforma + canal) ao abrir; cada aba consulta só quando aberta", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(HEADER_REPLY.clone()));

    renderDetail();

    expect(await screen.findByText("São Paulo")).not.toBeNull();
    expect(screen.getByText("+55 11 90000-0000")).not.toBeNull();

    // Nenhuma aba consultada ainda — só a consulta de topo saiu.
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(operationCalls(fetchMock, "CityHeader")).toHaveLength(1);
    for (const op of [ "CityProfile", "CityProtocolVersions", "CityRecipients", "CityAccounts", "CityCounts", "CityOperations", "CityAnalyticsStatus", "CityAnalyticsIndicators", "CityFeatures" ]) {
      expect(operationCalls(fetchMock, op)).toHaveLength(0);
    }

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(
        reply(200, {
          data: { city: { slug: "sp", accounts: [ { login: "op1", roles: [ "operator" ], active: true, mfaEnrolled: true } ] } }
        })
      )
    );

    await userEvent.setup().click(screen.getByRole("button", { name: "Contas" }));

    await waitFor(() => expect(operationCalls(fetchMock, "CityAccounts")).toHaveLength(1));
    expect(await screen.findByText("op1")).not.toBeNull();

    // Abrir "Contas" não disparou nenhuma outra aba.
    for (const op of [ "CityProfile", "CityProtocolVersions", "CityRecipients", "CityCounts", "CityOperations", "CityAnalyticsStatus", "CityAnalyticsIndicators", "CityFeatures" ]) {
      expect(operationCalls(fetchMock, op)).toHaveLength(0);
    }
  });

  it("erro de campo CITY_UNREACHABLE numa aba mostra código e mensagem só nela; o topo continua visível", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityAccounts")) {
        return Promise.resolve(
          reply(200, {
            data: { city: null },
            errors: [
              { message: "banco da cidade inacessível", path: [ "city", "accounts" ], extensions: { code: "CITY_UNREACHABLE" } }
            ]
          })
        );
      }
      if (body.query.includes("query CityProfile")) {
        return Promise.resolve(
          reply(200, { data: { city: { slug: "sp", consentTermVersion: "v3", profile: { name: "São Paulo", uf: "SP", ibgeCode: "3550308" } } } })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    await user.click(screen.getByRole("button", { name: "Contas" }));
    expect((await screen.findByRole("alert")).textContent).toBe("CITY_UNREACHABLE — banco da cidade inacessível");

    // O topo segue visível apesar do erro na aba.
    expect(screen.getByText("São Paulo")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Perfil" }));
    expect(await screen.findByText("3550308")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("CITY_ARCHIVED com a cidade inteira nula (path só ['city']) mostra o código e a mensagem na aba", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityCounts")) {
        return Promise.resolve(
          reply(200, {
            data: { city: null },
            errors: [ { message: "cidade arquivada", path: [ "city" ], extensions: { code: "CITY_ARCHIVED" } } ]
          })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    await user.click(screen.getByRole("button", { name: "Contagens" }));
    expect((await screen.findByRole("alert")).textContent).toBe("CITY_ARCHIVED — cidade arquivada");
  });

  it("CITY_READ_FAILED aparece do mesmo jeito", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityOperations")) {
        return Promise.resolve(
          reply(200, {
            data: { city: null },
            errors: [ { message: "falha ao ler o banco da cidade", path: [ "city", "operations" ], extensions: { code: "CITY_READ_FAILED" } } ]
          })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    await user.click(screen.getByRole("button", { name: "Operação" }));
    expect((await screen.findByRole("alert")).textContent).toBe("CITY_READ_FAILED — falha ao ler o banco da cidade");
  });

  it("api antiga: só a aba Analytics falha; o topo e as outras abas seguem", async () => {
    const user = userEvent.setup();
    const undefinedField = (field: string) => reply(200, {
      errors: [ { message: `Field '${field}' doesn't exist on type 'City'`, extensions: { code: "undefinedField" } } ]
    });
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityAnalyticsStatus")) return Promise.resolve(undefinedField("analyticsStatus"));
      if (body.query.includes("query CityAnalyticsIndicators")) return Promise.resolve(reply(200, {
        errors: [ {
          message: "ISO8601Date isn't a defined input type (on $from) (Did you mean `ISO8601DateTime`?)",
          extensions: { code: "variableRequiresValidType" }
        }, {
          message: "Field 'analyticsIndicators' doesn't exist on type 'City'",
          extensions: { code: "undefinedField" }
        } ]
      }));
      if (body.query.includes("query CityProfile")) {
        return Promise.resolve(
          reply(200, { data: { city: { slug: "sp", consentTermVersion: "v3", profile: { name: "São Paulo", uf: "SP", ibgeCode: "3550308" } } } })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    // O topo nunca pede campo de Analytics.
    expect(bodyOf(operationCalls(fetchMock, "CityHeader")[0]).query).not.toMatch(/analytics/i);

    await user.click(screen.getByRole("button", { name: "Analytics" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    for (const alert of screen.getAllByRole("alert")) {
      expect(alert.textContent).toMatch(/o api do módulo 14 precisa subir antes do maintenance/);
    }
    expect(operationCalls(fetchMock, "CityAnalyticsStatus")).toHaveLength(1);
    expect(operationCalls(fetchMock, "CityAnalyticsIndicators")).toHaveLength(1);

    // O topo continua, e a consulta dele não se repetiu.
    expect(screen.getByText("+55 11 90000-0000")).not.toBeNull();
    expect(operationCalls(fetchMock, "CityHeader")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Perfil" }));
    expect(await screen.findByText("3550308")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("api antiga: só a aba Funcionalidades falha; o topo e as outras abas seguem", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityFeatures")) {
        return Promise.resolve(reply(200, {
          errors: [ { message: "Field 'recordMode' doesn't exist on type 'City'", extensions: { code: "undefinedField" } } ]
        }));
      }
      if (body.query.includes("query CityProfile")) {
        return Promise.resolve(
          reply(200, { data: { city: { slug: "sp", consentTermVersion: "v3", profile: { name: "São Paulo", uf: "SP", ibgeCode: "3550308" } } } })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    // O topo nunca pede interruptor, modo nem IBGE de plataforma.
    expect(bodyOf(operationCalls(fetchMock, "CityHeader")[0]).query).not.toMatch(/features|recordMode|ibgeCode/);

    await user.click(screen.getByRole("button", { name: "Funcionalidades" }));
    expect((await screen.findByRole("alert")).textContent)
      .toMatch(/o api do módulo 16 precisa subir antes do maintenance/);
    expect(operationCalls(fetchMock, "CityFeatures")).toHaveLength(1);

    // O topo continua, e a consulta dele não se repetiu.
    expect(screen.getByText("+55 11 90000-0000")).not.toBeNull();
    expect(operationCalls(fetchMock, "CityHeader")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Perfil" }));
    expect(await screen.findByText("3550308")).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a aba BNAFAR só consulta quando aberta", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      return Promise.resolve(reply(200, { data: { cityBnafarStatus: {
        environment: "production", environmentEditable: false, startedOn: null, enabledDomains: [],
        alert: { late: 0, rejected: 0, lost: 0, lastFinishedOn: null }
      } } }));
    });
    renderDetail();
    await screen.findByText("São Paulo");
    expect(operationCalls(fetchMock, "CityBnafarStatus")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "BNAFAR" }));
    expect(await screen.findByText("Ambiente: produção")).not.toBeNull();
    expect(operationCalls(fetchMock, "CityBnafarStatus")).toHaveLength(1);
    expect(bodyOf(operationCalls(fetchMock, "CityBnafarStatus")[0]).variables).toEqual({ slug: "sp" });
  });

  it("'atualizar' numa aba refaz só a consulta daquela aba", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityAccounts")) {
        return Promise.resolve(
          reply(200, { data: { city: { slug: "sp", accounts: [ { login: "op1", roles: [], active: true, mfaEnrolled: false } ] } } })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    await user.click(screen.getByRole("button", { name: "Contas" }));
    await screen.findByText("op1");
    await waitFor(() => expect(operationCalls(fetchMock, "CityAccounts")).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "atualizar" }));

    await waitFor(() => expect(operationCalls(fetchMock, "CityAccounts")).toHaveLength(2));
    expect(operationCalls(fetchMock, "CityHeader")).toHaveLength(1);
    for (const op of [ "CityProfile", "CityProtocolVersions", "CityRecipients", "CityCounts", "CityOperations" ]) {
      expect(operationCalls(fetchMock, op)).toHaveLength(0);
    }
  });

  it("reabrir uma aba já carregada serve do cache — só 'atualizar' abre conexão nova (ruling P5, spec §6: sem atualização automática)", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((_url, init) => {
      const body = bodyOf([ _url, init ]);
      if (body.query.includes("query CityHeader")) return Promise.resolve(HEADER_REPLY.clone());
      if (body.query.includes("query CityAccounts")) {
        return Promise.resolve(
          reply(200, { data: { city: { slug: "sp", accounts: [ { login: "op1", roles: [], active: true, mfaEnrolled: false } ] } } })
        );
      }
      if (body.query.includes("query CityProfile")) {
        return Promise.resolve(
          reply(200, { data: { city: { slug: "sp", consentTermVersion: "v3", profile: { name: "São Paulo", uf: "SP", ibgeCode: "3550308" } } } })
        );
      }
      return Promise.resolve(reply(200, { data: { city: { slug: "sp" } } }));
    });

    renderDetail();
    await screen.findByText("São Paulo");

    await user.click(screen.getByRole("button", { name: "Contas" }));
    await screen.findByText("op1");
    await waitFor(() => expect(operationCalls(fetchMock, "CityAccounts")).toHaveLength(1));

    await user.click(screen.getByRole("button", { name: "Perfil" }));
    await screen.findByText("3550308");

    await user.click(screen.getByRole("button", { name: "Contas" }));
    await screen.findByText("op1");

    // Reabrir "Contas" (já carregada) serve do cache: nenhuma segunda
    // conexão com o banco da cidade — só "atualizar" pede uma nova.
    expect(operationCalls(fetchMock, "CityAccounts")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "atualizar" }));
    await waitFor(() => expect(operationCalls(fetchMock, "CityAccounts")).toHaveLength(2));
  });

  // I3: um 403 (Origin recusada pelo api) na consulta de topo não pode
  // devolver o código cru (http_403) — nunca o código, sempre a mensagem
  // genérica em português.
  it("erro 403 da API na consulta de topo nunca mostra o código cru na tela", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({}), { status: 403 })));

    renderDetail();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("http_");
    expect(document.body.textContent).not.toContain("http_403");
  });
});
