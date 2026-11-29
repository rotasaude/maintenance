// src/screens/SupplyCatalogPanel.test.tsx
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { SupplyCatalogPanel } from "./SupplyCatalogPanel";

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

type Route = (body: { query: string; variables: Record<string, unknown> }) => Promise<Response> | Response;

function route(fetchMock: ReturnType<typeof vi.fn>, handlers: Record<string, Route>) {
  fetchMock.mockImplementation((_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    const name = Object.keys(handlers).find((op) => body.query.includes(op));
    return Promise.resolve(name ? handlers[name](body) : reply(500, {}));
  });
}

function renderPanel(props: { disabled?: boolean; onRunningChange?(running: boolean): void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  const onRunningChange = props.onRunningChange ?? (() => {});
  return { ...render(<SupplyCatalogPanel disabled={props.disabled ?? false} onRunningChange={onRunningChange} />, { wrapper }), client };
}

const TITLE = "Catálogo de materiais — CATMAT, classes 6515 e 6550 (todas as cidades do ambiente)";
const RELEASE = { id: "s1", importedAt: "2026-11-28T12:00:00Z", itemsCount: 4312, hiddenCount: 0 };
const COUNTS = [
  { group: "glucose_strip", count: 40 }, { group: "lancet", count: 12 }, { group: "insulin_syringe", count: 9 },
  { group: "pen_needle", count: 6 }, { group: "ostomy_bag", count: 31 }, { group: "ostomy_accessory", count: 0 },
  { group: "other", count: 2 }
];
const REVIEW = [
  {
    catmatCode: 439012, classCode: 6515, pdmName: "CATETER", description: "CATETER INTRAVENOSO, CALIBRE 20G",
    supplyUnit: "unidade", unitReview: true, group: "other", sigtapCode: null
  },
  {
    catmatCode: 612345, classCode: 6550, pdmName: "TIRA REAGENTE", description: "TIRA REAGENTE, GLICOSE, CAIXA",
    supplyUnit: "CAIXA 50,00 UN", unitReview: true, group: "glucose_strip", sigtapCode: null
  },
  {
    catmatCode: 701001, classCode: 6515, pdmName: "SISTEMA P/ ESTOMIA", description: "SISTEMA P/ ESTOMIA, TIPO: BOLSA, 2 PEÇAS",
    supplyUnit: "UNIDADE", unitReview: false, group: "other", sigtapCode: "0701050047"
  }
];

function catalogReply(release: unknown = RELEASE, counts: unknown[] = COUNTS, review: unknown[] = REVIEW) {
  return reply(200, { data: { supplyCatalog: { currentRelease: release, groupCounts: counts, reviewItems: review } } });
}
function importReply(payload: unknown) {
  return reply(200, { data: { importSupplyCatalog: payload } });
}

describe("SupplyCatalogPanel", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("versão, grupos e itens para revisar, sem undefined/null", async () => {
    route(fetchMock, { "query SupplyCatalog": () => catalogReply() });
    renderPanel();

    const panel = await screen.findByRole("region", { name: TITLE });
    expect(await within(panel).findByText("importado em 28/11/2026, 09:00 · 4.312 itens")).not.toBeNull();
    expect(within(panel).getByText(
      "tira de glicemia: 40 · lanceta: 12 · seringa de insulina: 9 · agulha de caneta: 6 · " +
      "bolsa de estomia: 31 · acessório de estomia: 0 · outro material: 2"
    )).not.toBeNull();
    expect(within(panel).getByText(/^A importação traz os materiais de uso em saúde do CATMAT \(Compras\.gov\)/).textContent).toBe(
      "A importação traz os materiais de uso em saúde do CATMAT (Compras.gov) e diz o que entrou, mudou e saiu. " +
      "Cada material recebe um grupo pela regra do PDM. Os que ficam em “outro material” ou com a unidade a conferir " +
      "aparecem abaixo; a correção é na regra do api; depois do deploy (ou do reinício do api), a próxima carga aplica. " +
      "Em produção, a carga é feita pela rake do operador."
    );

    const review = within(panel).getByRole("region", { name: "Materiais para revisar" });
    const table = within(review).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "CATMAT", "Classe", "PDM", "Descrição", "Unidade de fornecimento", "Grupo", "SIGTAP"
    ]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getAllByRole("cell").map((td) => td.textContent)).toEqual([
      "439012", "6515", "CATETER", "CATETER INTRAVENOSO, CALIBRE 20G", "unidade unidade a conferir", "outro material", "—"
    ]);
    expect(within(rows[1]).getByText("unidade a conferir")).not.toBeNull();
    expect(within(rows[1]).getByText("tira de glicemia")).not.toBeNull();
    expect(within(rows[2]).queryByText("unidade a conferir")).toBeNull();
    expect(within(rows[2]).getByText("0701050047")).not.toBeNull();
    // Só leitura (Q6): nenhum botão na tabela de revisão.
    expect(within(review).queryAllByRole("button")).toHaveLength(0);
    expect(within(panel).queryByText("mostrando os 50 primeiros")).toBeNull();

    expect(bodyOf(calls(fetchMock, "query SupplyCatalog")[0]).variables).toEqual({ first: 50 });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("sem versão, nenhum material ativo e nada para revisar", async () => {
    const zeros = COUNTS.map((c) => ({ ...c, count: 0 }));
    let answer = () => catalogReply(null, zeros, []);
    route(fetchMock, { "query SupplyCatalog": () => answer() });
    const user = userEvent.setup();
    renderPanel();

    const panel = await screen.findByRole("region", { name: TITLE });
    expect(await within(panel).findByText("nenhuma importação ainda — até a primeira, a farmácia não acha material nas entradas")).not.toBeNull();
    expect(within(panel).getByText("nenhum material ativo")).not.toBeNull();
    expect(within(panel).getByText("nenhum material para revisar")).not.toBeNull();
    // A primeira importação é por este botão.
    expect(within(panel).getByRole("button", { name: "Importar catálogo de materiais" })).not.toBeNull();

    // Lista vazia (api sem item nenhum): a mesma frase.
    answer = () => catalogReply(RELEASE, [], []);
    await user.click(within(panel).getByRole("button", { name: "atualizar" }));
    expect(await within(panel).findByText("importado em 28/11/2026, 09:00 · 4.312 itens")).not.toBeNull();
    expect(within(panel).getByText("nenhum material ativo")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("revisão cheia: avisa que mostra os 50 primeiros", async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ ...REVIEW[0], catmatCode: 500000 + i }));
    route(fetchMock, { "query SupplyCatalog": () => catalogReply(RELEASE, COUNTS, many) });
    renderPanel();
    expect(await screen.findByText("mostrando os 50 primeiros")).not.toBeNull();
  });

  it("importar: uma mutation sem variáveis, frase e releitura", async () => {
    const user = userEvent.setup();
    let finish: (r: Response) => void = () => {};
    const running: boolean[] = [];
    route(fetchMock, {
      "query SupplyCatalog": () => catalogReply(),
      "mutation ImportSupplyCatalog": () => new Promise<Response>((resolve) => { finish = resolve; })
    });
    renderPanel({ onRunningChange: (r) => running.push(r) });

    const panel = await screen.findByRole("region", { name: TITLE });
    await user.click(await within(panel).findByRole("button", { name: "Importar catálogo de materiais" }));
    expect(calls(fetchMock, "mutation ImportSupplyCatalog")).toHaveLength(0);
    await user.dblClick(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));

    await waitFor(() => expect(calls(fetchMock, "mutation ImportSupplyCatalog")).toHaveLength(1));
    const sent = bodyOf(calls(fetchMock, "mutation ImportSupplyCatalog")[0]);
    expect(sent.variables).toEqual({});
    expect(sent.query).toContain("importSupplyCatalog {");
    await waitFor(() => expect(running.at(-1)).toBe(true));
    expect((within(panel).getByRole("button", { name: "…" }) as HTMLButtonElement).disabled).toBe(true);

    const before = calls(fetchMock, "query SupplyCatalog").length;
    finish(importReply({ ok: true, releaseId: "s2", added: 40, changed: 7, removed: 2, errors: [] }));
    expect((await within(panel).findByRole("status")).textContent).toBe(
      "Catálogo de materiais importado: 40 entraram, 7 mudaram, 2 saíram. " +
      "Os que saíram deixam de aparecer nas entradas; lotes já recebidos não mudam."
    );
    await waitFor(() => expect(calls(fetchMock, "query SupplyCatalog").length).toBeGreaterThan(before));
    await waitFor(() => expect(running.at(-1)).toBe(false));
    expect(calls(fetchMock, "mutation ImportSupplyCatalog")).toHaveLength(1);
  });

  it("desmontar durante a importação libera o bloqueio do pai", async () => {
    const user = userEvent.setup();
    const running: boolean[] = [];
    route(fetchMock, {
      "query SupplyCatalog": () => catalogReply(),
      "mutation ImportSupplyCatalog": () => new Promise<Response>(() => {})
    });
    const { unmount } = renderPanel({ onRunningChange: (r) => running.push(r) });

    const panel = await screen.findByRole("region", { name: TITLE });
    await user.click(await within(panel).findByRole("button", { name: "Importar catálogo de materiais" }));
    await user.click(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));
    await waitFor(() => expect(running.at(-1)).toBe(true));

    unmount();
    expect(running.at(-1)).toBe(false);
  });

  it("disabled: o botão de importar fica desabilitado", async () => {
    route(fetchMock, { "query SupplyCatalog": () => catalogReply() });
    renderPanel({ disabled: true });
    const button = await screen.findByRole("button", { name: "Importar catálogo de materiais" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("recusas da fonte e rede caída relêem a versão", async () => {
    const user = userEvent.setup();
    let answer: () => Response | Promise<Response> = () => importReply({
      ok: false, releaseId: null, added: null, changed: null, removed: null,
      errors: [ { path: "catalog", message: "source_unavailable" } ]
    });
    route(fetchMock, {
      "query SupplyCatalog": () => catalogReply(),
      "mutation ImportSupplyCatalog": () => answer()
    });
    renderPanel();
    const panel = await screen.findByRole("region", { name: TITLE });

    await user.click(await within(panel).findByRole("button", { name: "Importar catálogo de materiais" }));
    await user.click(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));
    expect((await within(panel).findByRole("alert")).textContent)
      .toBe("o Compras.gov não respondeu — nada mudou; tente de novo mais tarde");
    expect(within(panel).getByText("importado em 28/11/2026, 09:00 · 4.312 itens")).not.toBeNull();

    answer = () => importReply({
      ok: false, releaseId: null, added: null, changed: null, removed: null,
      errors: [ { path: "catalog", message: "suspicious_drop" } ]
    });
    await user.click(within(panel).getByRole("button", { name: "Importar catálogo de materiais" }));
    await user.click(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));
    await waitFor(() => expect(within(panel).getByRole("alert").textContent).toBe(
      "uma das classes do CATMAT (6515 ou 6550) veio com menos da metade dos itens ativos — nada mudou; confira a fonte antes de importar de novo"
    ));

    // Rede caída: o api pode ter concluído; relê a versão mesmo assim.
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    const before = calls(fetchMock, "query SupplyCatalog").length;
    await user.click(within(panel).getByRole("button", { name: "Importar catálogo de materiais" }));
    await user.click(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));
    await waitFor(() => expect(within(panel).getByRole("alert").textContent).toBe("sem conexão com a API"));
    await waitFor(() => expect(calls(fetchMock, "query SupplyCatalog").length).toBeGreaterThan(before));

    // "atualizar" limpa a mensagem.
    await user.click(await within(panel).findByRole("button", { name: "atualizar" }));
    await waitFor(() => expect(within(panel).queryByRole("alert")).toBeNull());
  });

  it("recusa do envelope (payload nulo): o código e a mensagem do api", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query SupplyCatalog": () => catalogReply(),
      "mutation ImportSupplyCatalog": () => reply(200, {
        data: { importSupplyCatalog: null },
        errors: [ { message: "sessão sem permissão de escrita", path: [ "importSupplyCatalog" ], extensions: { code: "FORBIDDEN" } } ]
      })
    });
    renderPanel();
    const panel = await screen.findByRole("region", { name: TITLE });
    await user.click(await within(panel).findByRole("button", { name: "Importar catálogo de materiais" }));
    await user.click(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe("FORBIDDEN — sessão sem permissão de escrita");
  });

  it("consulta nula: sem erro, o texto de sem versão e nenhum botão de importar; com erro de campo, o código e a mensagem", async () => {
    const user = userEvent.setup();
    let answer = () => reply(200, { data: { supplyCatalog: null } });
    route(fetchMock, { "query SupplyCatalog": () => answer() });
    renderPanel();
    const panel = await screen.findByRole("region", { name: TITLE });
    expect(await within(panel).findByText("nenhuma importação ainda — até a primeira, a farmácia não acha material nas entradas")).not.toBeNull();
    expect(within(panel).queryByRole("button", { name: "Importar catálogo de materiais" })).toBeNull();
    expect(within(panel).queryByRole("alert")).toBeNull();

    answer = () => reply(200, {
      data: { supplyCatalog: null },
      errors: [ { message: "falha ao ler o catálogo", path: [ "supplyCatalog" ], extensions: { code: "INTERNAL" } } ]
    });
    await user.click(within(panel).getByRole("button", { name: "atualizar" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe("INTERNAL — falha ao ler o catálogo");
    expect(within(panel).queryByText(/^nenhuma importação ainda/)).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Importar catálogo de materiais" })).toBeNull();
  });

  it("api antigo derruba só o painel; grupo desconhecido cru", async () => {
    const user = userEvent.setup();
    let answer = () => reply(200, {
      errors: [ {
        message: "Field 'supplyCatalog' doesn't exist on type 'Query'",
        extensions: { code: "undefinedField", typeName: "Query", fieldName: "supplyCatalog" }
      } ]
    });
    route(fetchMock, { "query SupplyCatalog": () => answer() });
    renderPanel();
    const panel = await screen.findByRole("region", { name: TITLE });
    expect((await within(panel).findByRole("alert")).textContent)
      .toBe("esta API ainda não tem o catálogo de materiais — o api do módulo 27 precisa subir antes do maintenance");
    expect(within(panel).queryByRole("button", { name: "Importar catálogo de materiais" })).toBeNull();

    answer = () => catalogReply(RELEASE, [ ...COUNTS, { group: "catheter", count: 3 } ], []);
    await user.click(within(panel).getByRole("button", { name: "atualizar" }));
    expect(await within(panel).findByText(/ · outro material: 2 · catheter: 3$/)).not.toBeNull();
    expect(within(panel).queryByRole("alert")).toBeNull();
  });
});
