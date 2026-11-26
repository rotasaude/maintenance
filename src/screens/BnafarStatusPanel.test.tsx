import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { BnafarStatusPanel } from "./BnafarStatusPanel";
import { CODE_MISSING_TEXT } from "./NotifiableDiseaseListForm";
import { STEP_UP_CODE_LOCK_WARNING } from "../components/StepUpCode";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function bodyOf(call: unknown[]): { query: string; variables: Record<string, unknown> } {
  return JSON.parse((call[1] as RequestInit).body as string);
}
function calls(fetchMock: ReturnType<typeof vi.fn>, operation: string) {
  return fetchMock.mock.calls.filter((call) => bodyOf(call).query.includes(operation));
}

type Status = {
  alert: { late: number; rejected: number; lost: number; lastFinishedOn: string | null };
  enabledDomains: string[]; environment: string; environmentEditable: boolean; startedOn: string | null;
};
const PROD: Status = {
  alert: { late: 2, rejected: 1, lost: 0, lastFinishedOn: "2026-11-20" },
  enabledDomains: [ "medication", "vector_control" ], environment: "production", environmentEditable: true, startedOn: "2026-11-01"
};
const HOMOLOG: Status = { ...PROD, environment: "homologation" };
const BANNER = { name: "situação do envio à BNAFAR" };

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { client, invalidate, ...render(<BnafarStatusPanel slug="sp" />, { wrapper }) };
}

describe("BnafarStatusPanel", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let status: Status | null;
  let readErrors: unknown[] | undefined;
  let switchReply: unknown;

  beforeEach(() => {
    status = PROD; readErrors = undefined; switchReply = { ok: true, errors: [] };
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetBnafarEnvironment")) {
        const reply_ = switchReply as { ok: boolean } | null;
        if (reply_?.ok) status = { ...(status as Status), environment: body.variables.environment as string };
        return Promise.resolve(reply(200, { data: { setBnafarEnvironment: switchReply } }));
      }
      if (readErrors) return Promise.resolve(reply(200, { data: { cityBnafarStatus: null }, errors: readErrors }));
      return Promise.resolve(reply(200, { data: { cityBnafarStatus: status } }));
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  it("a faixa com as frases, o ambiente, as datas e os tipos na ordem do api", async () => {
    renderPanel();
    const banner = await screen.findByRole("alert", BANNER);
    expect(banner.textContent).toMatch(/2 remessas ainda não concluídas/);
    expect(banner.textContent).toMatch(/1 registro recusado/);
    expect(banner.textContent).not.toMatch(/perdido/);
    expect(screen.getByText("Ambiente: produção")).not.toBeNull();
    expect(screen.getByText("Envio desde: 01/11/2026")).not.toBeNull();
    expect(screen.getByText("Última remessa concluída: 20/11/2026")).not.toBeNull();
    expect(screen.getByText("Tipos ligados ao envio: medicamentos, endemias e zoonoses")).not.toBeNull();
    expect(bodyOf(fetchMock.mock.calls[0]).variables).toEqual({ slug: "sp" });
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("sem alerta, nenhuma faixa; sem datas nem tipos, as frases de vazio", async () => {
    status = { ...PROD, alert: { late: 0, rejected: 0, lost: 0, lastFinishedOn: null }, enabledDomains: [], startedOn: null };
    renderPanel();
    await screen.findByText("Ambiente: produção");
    expect(screen.queryByRole("alert", BANNER)).toBeNull();
    expect(screen.getByText("Envio desde: ainda não começou")).not.toBeNull();
    expect(screen.getByText("Última remessa concluída: nenhuma ainda")).not.toBeNull();
    expect(screen.getByText("Tipos ligados ao envio: nenhum")).not.toBeNull();
  });

  it("domínio e ambiente desconhecidos aparecem crus", async () => {
    status = { ...PROD, environment: "sandbox", enabledDomains: [ "medication", "novo_tipo" ] };
    renderPanel();
    expect(await screen.findByText("Ambiente: sandbox")).not.toBeNull();
    expect(screen.getByText("Tipos ligados ao envio: medicamentos, novo_tipo")).not.toBeNull();
  });

  it("api antigo: a frase do módulo 27b", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(200, {
      errors: [ { message: "Field 'cityBnafarStatus' doesn't exist on type 'Query'", extensions: { code: "undefinedField" } } ]
    })));
    renderPanel();
    expect((await screen.findByRole("alert")).textContent)
      .toBe("o api ainda não tem o envio à BNAFAR: suba o api do módulo 27b antes do maintenance");
  });

  it("cidade inexistente: a leitura nula sem erro", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(200, { data: { cityBnafarStatus: null } })));
    renderPanel();
    expect(await screen.findByText("cidade inexistente")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /trocar para/ })).toBeNull();
  });

  it("cidade inalcançável: o código na tela, nada de undefined", async () => {
    readErrors = [ { message: "banco da cidade fora do ar", path: [ "cityBnafarStatus" ], extensions: { code: "CITY_UNREACHABLE" } } ];
    renderPanel();
    expect((await screen.findByRole("alert")).textContent).toBe("CITY_UNREACHABLE — banco da cidade fora do ar");
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("não editável: sem botão", async () => {
    status = { ...PROD, environmentEditable: false };
    renderPanel();
    expect(await screen.findByText("o ambiente só se troca fora de produção")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /trocar para/ })).toBeNull();
    expect(screen.queryByLabelText("Código")).toBeNull();
  });

  it("ida sem código: a mutation leva só citySlug e environment, relê e invalida as funcionalidades", async () => {
    const user = userEvent.setup();
    const { client, invalidate } = renderPanel();
    await screen.findByText("Ambiente: produção");
    expect(screen.queryByLabelText("Código")).toBeNull();
    expect(screen.getByText(/A troca muda a credencial em uso/)).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "trocar para homologação" }));
    expect(calls(fetchMock, "mutation SetBnafarEnvironment")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: trocar o envio desta cidade para homologação" }));

    expect(await screen.findByText("Ambiente: homologação")).not.toBeNull();
    const sent = calls(fetchMock, "mutation SetBnafarEnvironment");
    expect(sent).toHaveLength(1);
    expect(bodyOf(sent[0]).variables).toEqual({ citySlug: "sp", environment: "homologation" });
    expect(Object.keys(bodyOf(sent[0]).variables)).not.toContain("code");
    expect(calls(fetchMock, "query CityBnafarStatus")).toHaveLength(2);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "bnafar" ] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "features" ] });
    void client;
  });

  it("recusa na ida: a frase, o ambiente continua produção e nada é invalidado", async () => {
    const user = userEvent.setup();
    switchReply = { ok: false, errors: [ { path: "environment", message: "environment_not_allowed" } ] };
    const { invalidate } = renderPanel();
    await screen.findByText("Ambiente: produção");
    await user.click(screen.getByRole("button", { name: "trocar para homologação" }));
    await user.click(screen.getByRole("button", { name: /confirmar: trocar/ }));
    expect((await screen.findByText("o ambiente de homologação só existe fora de produção"))).not.toBeNull();
    expect(screen.getByText("Ambiente: produção")).not.toBeNull();
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: [ "city", "sp", "features" ] });
  });

  it("volta com código; código curto não sai; recusa no campo; o código fora do cache", async () => {
    const user = userEvent.setup();
    status = HOMOLOG;
    const { client, invalidate } = renderPanel();
    await screen.findByText("Ambiente: homologação");
    const field = screen.getByLabelText("Código") as HTMLInputElement;

    // código curto: nada sai
    await user.type(field, "123");
    await user.click(screen.getByRole("button", { name: "trocar para produção" }));
    await user.click(screen.getByRole("button", { name: "confirmar: trocar o envio desta cidade para produção" }));
    expect(screen.getByText(CODE_MISSING_TEXT)).not.toBeNull();
    expect(calls(fetchMock, "mutation SetBnafarEnvironment")).toHaveLength(0);

    // recusa do step-up: no campo, com o aviso de bloqueio, e o código é limpo
    switchReply = { ok: false, errors: [ { path: "code", message: "código inválido" } ] };
    await user.clear(field);
    await user.type(field, "654321");
    await user.click(screen.getByRole("button", { name: "trocar para produção" }));
    await user.click(screen.getByRole("button", { name: /confirmar: trocar/ }));
    expect(await screen.findByText("código inválido")).not.toBeNull();
    expect(screen.getByText(STEP_UP_CODE_LOCK_WARNING)).not.toBeNull();
    const sent = calls(fetchMock, "mutation SetBnafarEnvironment");
    expect(sent).toHaveLength(1);
    expect(bodyOf(sent[0]).variables).toEqual({ citySlug: "sp", environment: "production", code: "654321" });
    expect(field.value).toBe("");
    expect(screen.getByText("Ambiente: homologação")).not.toBeNull();

    // sucesso: invalida os dois e o código nunca esteve no cache de mutations
    switchReply = { ok: true, errors: [] };
    await user.type(field, "111222");
    await user.click(screen.getByRole("button", { name: "trocar para produção" }));
    await user.click(screen.getByRole("button", { name: /confirmar: trocar/ }));
    expect(await screen.findByText("Ambiente: produção")).not.toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "bnafar" ] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "features" ] });
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(JSON.stringify(client.getQueryCache().getAll().map((q) => q.state.data))).not.toMatch(/111222|654321/);
  });

  it("troca com CITY_UNREACHABLE: mostra o código e relê a situação", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetBnafarEnvironment")) {
        return Promise.resolve(reply(200, {
          data: { setBnafarEnvironment: null },
          errors: [ { message: "banco fora do ar", path: [ "setBnafarEnvironment" ], extensions: { code: "CITY_UNREACHABLE" } } ]
        }));
      }
      return Promise.resolve(reply(200, { data: { cityBnafarStatus: status } }));
    });
    const { invalidate } = renderPanel();
    await screen.findByText("Ambiente: produção");
    await user.click(screen.getByRole("button", { name: "trocar para homologação" }));
    await user.click(screen.getByRole("button", { name: /confirmar: trocar/ }));
    expect(await screen.findByText("CITY_UNREACHABLE — banco fora do ar")).not.toBeNull();
    await waitFor(() => expect(calls(fetchMock, "query CityBnafarStatus")).toHaveLength(2));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "features" ] });
  });

  it("volta a produção com payload nulo: resultado desconhecido relê as duas abas", async () => {
    const user = userEvent.setup();
    status = HOMOLOG;
    switchReply = null;
    const { invalidate } = renderPanel();
    await screen.findByText("Ambiente: homologação");
    await user.type(screen.getByLabelText("Código"), "654321");
    await user.click(screen.getByRole("button", { name: "trocar para produção" }));
    await user.click(screen.getByRole("button", { name: /confirmar: trocar/ }));
    expect(await screen.findByText("erro inesperado")).not.toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "bnafar" ] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "features" ] });
  });

  it("falha de rede na troca: mostra uma mensagem (nunca undefined) e relê as duas abas", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const body = bodyOf([ url, init ]);
      if (body.query.includes("mutation SetBnafarEnvironment")) return Promise.reject(new TypeError("Failed to fetch"));
      return Promise.resolve(reply(200, { data: { cityBnafarStatus: status } }));
    });
    const { invalidate } = renderPanel();
    await screen.findByText("Ambiente: produção");
    await user.click(screen.getByRole("button", { name: "trocar para homologação" }));
    await user.click(screen.getByRole("button", { name: /confirmar: trocar/ }));
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.some((a) => (a.textContent ?? "").length > 0 && !/undefined|null/.test(a.textContent ?? "") && !/BNAFAR/.test(a.getAttribute("aria-label") ?? ""))).toBe(true);
    expect(document.body.textContent).not.toMatch(/undefined/);
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "bnafar" ] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [ "city", "sp", "features" ] });
    });
  });
});
