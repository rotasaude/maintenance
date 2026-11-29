// src/screens/MedicationCatalog.test.tsx
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MedicationCatalog } from "./MedicationCatalog";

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

const RELEASE = { id: "r1", importedAt: "2026-10-09T12:00:00Z", itemsCount: 6778, hiddenCount: 2 };
const REVIEW = [
  { catmatCode: 271234, sourceDescription: "PARACETAMOL, CONCENTRACAO: 200MG/ML, FORMA FARMACEUTICA:", parseStatus: "review" },
  { catmatCode: 270001, sourceDescription: "KIT DE MEDICAMENTOS DIVERSOS", parseStatus: "review" }
];

function catalogReply(release: unknown = RELEASE, review: unknown[] = REVIEW) {
  return reply(200, { data: { medicationCatalog: { currentRelease: release, reviewItems: review } } });
}

type Route = (body: { query: string; variables: Record<string, unknown> }) => Promise<Response> | Response;

// Módulo 27 (pré-voo P3): o painel de materiais tem consulta própria e fica
// montado na tela; por padrão ele recebe o catálogo vazio, e um handler do
// teste o sobrescreve.
function supplyCatalogReply(supplyCatalog: unknown = { currentRelease: null, groupCounts: [], reviewItems: [] }) {
  return reply(200, { data: { supplyCatalog } });
}

function route(fetchMock: ReturnType<typeof vi.fn>, handlers: Record<string, Route>) {
  const all: Record<string, Route> = { "query SupplyCatalog": () => supplyCatalogReply(), ...handlers };
  fetchMock.mockImplementation((_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    const name = Object.keys(all).find((op) => body.query.includes(op));
    return Promise.resolve(name ? all[name](body) : reply(500, {}));
  });
}

const TITLE = "Catálogo de medicamentos — CATMAT, classe 6505 (todas as cidades do ambiente)";

function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { ...render(<MedicationCatalog />, { wrapper }), client };
}

describe("MedicationCatalog", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("mostra a versão atual e os itens para revisar, sem undefined/null", async () => {
    route(fetchMock, { "query MedicationCatalog": () => catalogReply() });
    renderScreen();

    expect(await screen.findByText("importado em 09/10/2026, 09:00 · 6.778 itens · 2 ocultos para revisão")).not.toBeNull();
    const review = screen.getByRole("region", { name: "Itens para revisar" });
    expect(within(review).getByText("271234")).not.toBeNull();
    expect(within(review).getByText("KIT DE MEDICAMENTOS DIVERSOS")).not.toBeNull();
    expect(within(review).getAllByText("para revisar")).toHaveLength(2);
    expect(bodyOf(calls(fetchMock, "query MedicationCatalog")[0]).variables).toEqual({ first: 50 });
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("nenhuma importação ainda e nada para revisar", async () => {
    route(fetchMock, { "query MedicationCatalog": () => catalogReply(null, []) });
    renderScreen();
    expect(await screen.findByText("nenhuma importação ainda — até a primeira, a receita só aceita texto livre")).not.toBeNull();
    expect(screen.getByText("nenhum item para revisar")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("mais ocultos do que a página: avisa quantos faltam", async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ catmatCode: 300000 + i, sourceDescription: `ITEM ${i}`, parseStatus: "review" }));
    route(fetchMock, { "query MedicationCatalog": () => catalogReply({ ...RELEASE, hiddenCount: 312 }, many) });
    renderScreen();
    expect(await screen.findByText("mostrando 50 de 312 itens ocultos")).not.toBeNull();
  });

  it("importar o CATMAT pede confirmação, trava os dois botões enquanto roda e diz o resultado", async () => {
    const user = userEvent.setup();
    let finish: (r: Response) => void = () => {};
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => new Promise<Response>((resolve) => { finish = resolve; })
    });
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    expect(calls(fetchMock, "mutation ImportMedicationCatalog")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));

    expect((await screen.findByRole("status")).textContent).toBe("importando… pode levar alguns minutos — não feche esta aba");
    expect((screen.getByRole("button", { name: "importar as listas da Anvisa" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls(fetchMock, "mutation ImportMedicationCatalog")).toHaveLength(1);

    finish(reply(200, { data: { importMedicationCatalog: {
      ok: true, releaseId: "r2", added: 40, changed: 7, removed: 12, errors: []
    } } }));

    expect(await screen.findByText(
      "Catálogo importado: 40 entraram, 7 mudaram, 12 saíram. Os que saíram deixam de aparecer na busca da receita; receitas já emitidas não mudam."
    )).not.toBeNull();
    await waitFor(() => expect(calls(fetchMock, "query MedicationCatalog").length).toBeGreaterThanOrEqual(2));
    expect((screen.getByRole("button", { name: "importar as listas da Anvisa" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("Compras.gov fora do ar: diz que nada mudou e a versão continua a mesma", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => reply(200, { data: { importMedicationCatalog: {
        ok: false, releaseId: null, added: null, changed: null, removed: null,
        errors: [ { path: "catalog", message: "source_unavailable" } ]
      } } })
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));
    expect((await screen.findByRole("alert")).textContent)
      .toBe("o Compras.gov não respondeu — nada mudou; tente de novo mais tarde");
    expect(screen.getByText("importado em 09/10/2026, 09:00 · 6.778 itens · 2 ocultos para revisão")).not.toBeNull();
  });

  it("importar as listas da Anvisa: diz quantos foram marcados", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportAnvisaLists": () => reply(200, { data: { importAnvisaLists: {
        ok: true, antimicrobials: 118, controlled: 402, errors: []
      } } })
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar as listas da Anvisa" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar as listas da Anvisa agora" }));
    expect(await screen.findByText(
      "Listas da Anvisa importadas: 118 antimicrobianos (IN 360/2025) e 402 controlados (Portaria 344) marcados no catálogo."
    )).not.toBeNull();
  });

  it("recusa do envelope (payload nulo): mostra o código e a mensagem do api", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportAnvisaLists": () => reply(200, {
        data: { importAnvisaLists: null },
        errors: [ { message: "sessão sem permissão de escrita", path: [ "importAnvisaLists" ], extensions: { code: "FORBIDDEN" } } ]
      })
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar as listas da Anvisa" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar as listas da Anvisa agora" }));
    expect((await screen.findByRole("alert")).textContent).toBe("FORBIDDEN — sessão sem permissão de escrita");
  });

  it("api sem o 19c: explica a ordem de deploy", async () => {
    route(fetchMock, { "query MedicationCatalog": () => reply(200, {
      errors: [ {
        message: "Field 'medicationCatalog' doesn't exist on type 'Query'",
        extensions: { code: "undefinedField", typeName: "Query", fieldName: "medicationCatalog" }
      } ]
    }) });
    renderScreen();
    expect((await screen.findByRole("alert")).textContent)
      .toMatch(/o api do módulo 19c precisa subir antes do maintenance/);
  });

  it("falha de rede na importação: mostra o alerta e relê a versão atual", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => reply(504, {})
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));
    expect(await screen.findByRole("alert")).not.toBeNull();
    await waitFor(() => expect(calls(fetchMock, "query MedicationCatalog").length).toBeGreaterThanOrEqual(2));
  });

  it("depois de uma falha, clicar em atualizar limpa a mensagem", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => reply(504, {})
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));
    expect(await screen.findByRole("alert")).not.toBeNull();
    const panel = screen.getByRole("region", { name: TITLE });
    await user.click(await within(panel).findByRole("button", { name: "atualizar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("depois de uma falha, iniciar outra importação limpa a mensagem antiga", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => reply(504, {}),
      "mutation ImportAnvisaLists": () => new Promise<Response>(() => {})
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));
    expect(await screen.findByRole("alert")).not.toBeNull();
    await user.click(await screen.findByRole("button", { name: "importar as listas da Anvisa" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar as listas da Anvisa agora" }));
    await screen.findByRole("status");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

// --- OBM (módulo 27b; Q12, Q47; pré-voo F-05..F-10, F-24) ---
const OBM_SECTION = "OBM — VMP e apresentações (AMPP)";
const OBM_CSV = "ampp,vmp,descricao\n1234567890123,9876543210987,DIPIRONA 500 MG\n";
const OBM_B64 = btoa(OBM_CSV);
const FILE_NAME = "obm-oficial-2026-11.csv";

function obmFile(size?: number): File {
  const file = new File([ OBM_CSV ], FILE_NAME, { type: "text/csv" });
  if (size !== undefined) Object.defineProperty(file, "size", { value: size });
  return file;
}

const OBM_OK = {
  ok: true, added: 1203, changed: 7, deactivated: 2, vmpLinked: 980, unmatched: 14, errors: [], rejectedLines: null
};
function obmReply(payload: unknown) {
  return reply(200, { data: { importObmCatalog: payload } });
}
function obmRefusal(errors: unknown[], rejectedLines: unknown = null) {
  return obmReply({
    ok: false, added: null, changed: null, deactivated: null, vmpLinked: null, unmatched: null, errors, rejectedLines
  });
}

async function chooseAndType(user: ReturnType<typeof userEvent.setup>, file: File | null, code: string) {
  const section = await screen.findByRole("region", { name: OBM_SECTION });
  if (file) await user.upload(within(section).getByLabelText("Arquivo oficial do OBM"), file);
  const field = within(section).getByLabelText("Código") as HTMLInputElement;
  await user.clear(field);
  if (code) await user.type(field, code);
  return { section, field };
}

describe("MedicationCatalog — OBM", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("a seção: arquivo .csv, campo Código com a ajuda do step-up, botão Importar OBM, sem alerta", async () => {
    route(fetchMock, { "query MedicationCatalog": () => catalogReply() });
    renderScreen();
    const section = await screen.findByRole("region", { name: OBM_SECTION });
    const input = within(section).getByLabelText("Arquivo oficial do OBM") as HTMLInputElement;
    expect(input.type).toBe("file");
    expect(input.accept).toBe(".csv,text/csv");
    expect(within(section).getByText("Se acabou de entrar, espere o próximo código.")).not.toBeNull();
    expect(within(section).getByRole("button", { name: "Importar OBM" })).not.toBeNull();
    expect(section.querySelector("form")).toBeNull();
    expect(screen.getByText(/O OBM traz o VMP de cada medicamento e as apresentações \(AMPP\) de cada fabricante, usados no envio à BNAFAR\. O portal não tem download automático: importe o arquivo oficial\./)).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // A lista de revisão só é pedida depois do clique.
    expect(calls(fetchMock, "query ObmUnmatched")).toHaveLength(0);
  });

  it("OBM: TOTP conferido antes, um pedido, recusa no campo, código limpo, arquivo grande recusado", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => obmRefusal([ { path: "code", message: "código inválido" } ])
    });
    renderScreen();

    // Sem arquivo: nada sai.
    let { section, field } = await chooseAndType(user, null, "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect(within(section).getByRole("alert").textContent).toBe("escolha o arquivo oficial do OBM");
    expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(0);

    // Código curto: nada sai; a recusa local fica no campo, sem o aviso de bloqueio.
    ({ section, field } = await chooseAndType(user, obmFile(), "12345"));
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect(within(section).getByRole("alert").textContent).toBe("informe o código do autenticador");
    expect(within(section).queryByText("Tentativas erradas contam para o bloqueio da conta.")).toBeNull();
    expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(0);

    // Arquivo e código: um pedido, exatamente { fileBase64, code }; o código esvazia.
    await user.type(field, "6");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await waitFor(() => expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(1));
    const sent = bodyOf(calls(fetchMock, "mutation ImportObmCatalog")[0]);
    expect(Object.keys(sent.variables).sort()).toEqual([ "code", "fileBase64" ]);
    expect(sent.variables).toEqual({ fileBase64: OBM_B64, code: "123456" });
    expect(field.value).toBe("");

    // Recusa do TOTP: no campo, com o aviso de bloqueio.
    expect((await within(section).findByRole("alert")).textContent).toBe("código inválido");
    expect(within(section).getByText("Tentativas erradas contam para o bloqueio da conta.")).not.toBeNull();

    // Arquivo grande: recusado antes, nenhuma chamada nova, e o código esvazia.
    ({ section, field } = await chooseAndType(user, obmFile(5_000_001), "654321"));
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect(within(section).getByRole("alert").textContent).toBe("o arquivo passa de 5 MB");
    expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(1);
    expect(field.value).toBe("");
  });

  it("documento: uma mutation, um campo de raiz, sem fragmento nem __typename, variável $fileBase64; o nome do arquivo não sai", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => obmReply(OBM_OK)
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await waitFor(() => expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(1));
    const call = calls(fetchMock, "mutation ImportObmCatalog")[0];
    const { query } = bodyOf(call);
    expect(query.match(/\bmutation\b/g)).toHaveLength(1);
    expect(query).toContain("importObmCatalog(fileBase64: $fileBase64, code: $code)");
    expect(query).toContain("$fileBase64: String!");
    expect(query).not.toContain("fragment");
    expect(query).not.toContain("__typename");
    expect(query).not.toContain("query ");
    expect((call[1] as RequestInit).body as string).not.toContain(FILE_NAME);
    expect(String(call[0])).not.toContain(OBM_B64);
    expect(String(call[0])).not.toContain("123456");
  });

  it("borda do teto: 5.000.000 bytes sai; 5.000.001 é recusado sem fetch", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => obmReply(OBM_OK)
    });
    renderScreen();
    let { section } = await chooseAndType(user, obmFile(5_000_001), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect(within(section).getByRole("alert").textContent).toBe("o arquivo passa de 5 MB");
    expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(0);

    ({ section } = await chooseAndType(user, obmFile(5_000_000), "123456"));
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await waitFor(() => expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(1));
  });

  it("o duplo clique manda uma mutation", async () => {
    const user = userEvent.setup();
    let finish: (r: Response) => void = () => {};
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => new Promise<Response>((resolve) => { finish = resolve; })
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.dblClick(within(section).getByRole("button", { name: "Importar OBM" }));
    await waitFor(() => expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(1));
    // Resolve a importação e espera o estado final: só então a contagem é definitiva.
    finish(obmReply(OBM_OK));
    expect((await within(section).findByRole("status")).textContent).toContain("OBM importado:");
    expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(1);
  });

  it("durante a importação do OBM, os botões das três importações ficam desabilitados; depois, o resultado e as releituras", async () => {
    const user = userEvent.setup();
    let finish: (r: Response) => void = () => {};
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => new Promise<Response>((resolve) => { finish = resolve; })
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));

    expect((await screen.findByRole("status")).textContent).toBe("importando… pode levar alguns minutos — não feche esta aba");
    expect((screen.getByRole("button", { name: "importar o CATMAT" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "importar as listas da Anvisa" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(section).getByRole("button", { name: "…" }) as HTMLButtonElement).disabled).toBe(true);

    const before = calls(fetchMock, "query MedicationCatalog").length;
    finish(obmReply(OBM_OK));
    expect(await within(section).findByText(
      "OBM importado: 1.203 entraram, 7 mudaram, 2 desativadas, 980 medicamentos ligados ao VMP. " +
      "O AMPP passa a ser escolhido entre as apresentações de cada VMP. " +
      "14 apresentações sem item no catálogo vão para a lista de revisão."
    )).not.toBeNull();
    await waitFor(() => expect(calls(fetchMock, "query MedicationCatalog").length).toBeGreaterThan(before));
    expect((screen.getByRole("button", { name: "importar o CATMAT" }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(section).getByRole("button", { name: "Importar OBM" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("durante a importação do CATMAT, o Importar OBM fica desabilitado", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => new Promise<Response>(() => {})
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));
    await screen.findByRole("status");
    const section = screen.getByRole("region", { name: OBM_SECTION });
    expect((within(section).getByRole("button", { name: "Importar OBM" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ok: false com suspicious_drop: a frase do OBM, na seção", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => obmRefusal([ { path: "file", message: "suspicious_drop" } ])
    });
    renderScreen();
    const { section, field } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect((await within(section).findByRole("alert")).textContent)
      .toBe("o arquivo do OBM veio com menos da metade das apresentações ativas — nada mudou; confira a fonte");
    expect(within(section).queryByText("Tentativas erradas contam para o bloqueio da conta.")).toBeNull();
    expect(field.value).toBe("");
    expect(within(section).queryByRole("list", { name: "linhas recusadas" })).toBeNull();
  });

  it("arquivo recusado com linhas: a lista sob a recusa, sem ', coluna' quando nula, código desconhecido cru", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => obmRefusal([ { path: "file", message: "invalid_file" } ], [
        { line: 12, column: "ampp", code: "invalid" },
        { line: 40, column: null, code: "weird_thing" }
      ])
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect((await within(section).findByRole("alert")).textContent)
      .toBe("o arquivo do OBM está inválido (UTF-8, cabeçalho, AMPP ou VMP) — nada mudou");
    const list = within(section).getByRole("list", { name: "linhas recusadas" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "linha 12, coluna ampp: valor fora do formato",
      "linha 40: weird_thing"
    ]);
    expect(document.body.textContent).not.toMatch(/undefined|null/);
  });

  it("file_too_large do api e HTTP 413: a frase dos 5 MB", async () => {
    const user = userEvent.setup();
    let answer: () => Response = () => obmRefusal([ { path: "file", message: "file_too_large" } ]);
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => answer()
    });
    renderScreen();
    let { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect((await within(section).findByRole("alert")).textContent).toBe("o arquivo passa de 5 MB");

    answer = () => new Response("", { status: 413 });
    ({ section } = await chooseAndType(user, obmFile(), "654321"));
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await waitFor(() => expect(calls(fetchMock, "mutation ImportObmCatalog")).toHaveLength(2));
    expect((await within(section).findByRole("alert")).textContent).toBe("o arquivo passa de 5 MB");
  });

  it("recusa do envelope (payload nulo): o código e a mensagem do api, na seção", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => reply(200, {
        data: { importObmCatalog: null },
        errors: [ { message: "sessão sem permissão de escrita", path: [ "importObmCatalog" ], extensions: { code: "FORBIDDEN" } } ]
      })
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    expect((await within(section).findByRole("alert")).textContent).toBe("FORBIDDEN — sessão sem permissão de escrita");
  });

  it("api antigo: a frase do 27b, o catálogo continua", async () => {
    const user = userEvent.setup();
    const undefinedField = (field: string, type: string) => reply(200, {
      errors: [ { message: `Field '${field}' doesn't exist on type '${type}'`, extensions: { code: "undefinedField" } } ]
    });
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => undefinedField("importObmCatalog", "Mutation"),
      "query ObmUnmatched": () => undefinedField("obmUnmatched", "MedicationCatalog"),
      "mutation ImportAnvisaLists": () => reply(200, { data: { importAnvisaLists: {
        ok: true, antimicrobials: 118, controlled: 402, errors: []
      } } })
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    const OLD = "o api ainda não tem a carga do OBM: suba o api do módulo 27b antes do maintenance";
    expect((await within(section).findByRole("alert")).textContent).toBe(OLD);

    await user.click(within(section).getByRole("button", { name: "mostrar as apresentações sem correspondência" }));
    await waitFor(() => expect(within(section).getAllByRole("alert").map((a) => a.textContent)).toEqual([ OLD, OLD ]));

    // O resto do catálogo segue de pé.
    expect(screen.getByText("importado em 09/10/2026, 09:00 · 6.778 itens · 2 ocultos para revisão")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "importar as listas da Anvisa" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar as listas da Anvisa agora" }));
    expect(await screen.findByText(
      "Listas da Anvisa importadas: 118 antimicrobianos (IN 360/2025) e 402 controlados (Portaria 344) marcados no catálogo."
    )).not.toBeNull();
  });

  it("lista de revisão: só depois do clique, numa tabela, e relida depois de importar", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "query ObmUnmatched": () => reply(200, { data: { medicationCatalog: { obmUnmatched: [
        { amppCode: "1234567890123", vmpCode: "9876543210987", catmatCode: null, description: "DIPIRONA 500 MG COMPRIMIDO" },
        { amppCode: "1234567890124", vmpCode: "9876543210988", catmatCode: 271234, description: "PARACETAMOL 200 MG/ML" }
      ] } } }),
      "mutation ImportObmCatalog": () => obmReply(OBM_OK)
    });
    renderScreen();
    const section = await screen.findByRole("region", { name: OBM_SECTION });
    expect(calls(fetchMock, "query ObmUnmatched")).toHaveLength(0);

    await user.click(within(section).getByRole("button", { name: "mostrar as apresentações sem correspondência" }));
    expect(await within(section).findByText("DIPIRONA 500 MG COMPRIMIDO")).not.toBeNull();
    const table = within(section).getByRole("table");
    expect(within(table).getByText("1234567890123")).not.toBeNull();
    expect(within(table).getByText("271234")).not.toBeNull();
    expect(within(table).getByText("—")).not.toBeNull();
    expect(bodyOf(calls(fetchMock, "query ObmUnmatched")[0]).variables).toEqual({});
    expect(bodyOf(calls(fetchMock, "query ObmUnmatched")[0]).query).toContain("obmUnmatched(first: 50)");
    expect(document.body.textContent).not.toMatch(/undefined|null/);

    await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await within(section).findByText(/^OBM importado/);
    await waitFor(() => expect(calls(fetchMock, "query ObmUnmatched")).toHaveLength(2));
  });

  it("lista de revisão vazia: diz que não há nenhuma", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "query ObmUnmatched": () => reply(200, { data: { medicationCatalog: { obmUnmatched: [] } } })
    });
    renderScreen();
    const section = await screen.findByRole("region", { name: OBM_SECTION });
    await user.click(within(section).getByRole("button", { name: "mostrar as apresentações sem correspondência" }));
    expect(await within(section).findByText("nenhuma apresentação sem correspondência")).not.toBeNull();
  });

  it("nenhuma query leva code ou fileBase64; nada do segredo nos caches do queryClient", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "query ObmUnmatched": () => reply(200, { data: { medicationCatalog: { obmUnmatched: [] } } }),
      "mutation ImportObmCatalog": () => obmReply(OBM_OK)
    });
    const { client } = renderScreen();
    const section = await screen.findByRole("region", { name: OBM_SECTION });
    await user.click(within(section).getByRole("button", { name: "mostrar as apresentações sem correspondência" }));
    await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await within(section).findByText(/^OBM importado/);
    await waitFor(() => expect(calls(fetchMock, "query ObmUnmatched").length).toBeGreaterThanOrEqual(2));

    const queries = fetchMock.mock.calls.filter((call) => bodyOf(call).query.trimStart().startsWith("query"));
    expect(queries.length).toBeGreaterThan(0);
    for (const call of queries) {
      const keys = Object.keys(bodyOf(call).variables);
      expect(keys).not.toContain("code");
      expect(keys).not.toContain("fileBase64");
    }
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    const cached = JSON.stringify(client.getQueryCache().getAll().map((q) => ({ key: q.queryKey, data: q.state.data })));
    expect(cached).not.toContain("123456");
    expect(cached).not.toContain(OBM_B64);
    expect(cached).not.toContain(FILE_NAME);
  });
});

// --- Catálogo de materiais (módulo 27; pré-voo P3, P4, T2-2) ---
const SUPPLY_TITLE = "Catálogo de materiais — CATMAT, classes 6515 e 6550 (todas as cidades do ambiente)";
const IMPORT_RUNNING = "importando… pode levar alguns minutos — não feche esta aba";
const SUPPLY_RELEASE = { id: "s1", importedAt: "2026-11-28T12:00:00Z", itemsCount: 4312, hiddenCount: 0 };

async function disabled(container: HTMLElement, name: string): Promise<boolean> {
  return ((await within(container).findByRole("button", { name })) as HTMLButtonElement).disabled;
}

async function startSupplyImport(user: ReturnType<typeof userEvent.setup>) {
  const panel = await screen.findByRole("region", { name: SUPPLY_TITLE });
  await user.click(await within(panel).findByRole("button", { name: "Importar catálogo de materiais" }));
  await user.dblClick(within(panel).getByRole("button", { name: "confirmar: importar o catálogo de materiais agora" }));
  return panel;
}

describe("MedicationCatalog — uma importação por vez entre as quatro (módulo 27)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("com a de materiais pendente, CATMAT, Anvisa e OBM desabilitados e o aviso uma vez; o duplo clique manda uma mutation", async () => {
    const user = userEvent.setup();
    let finish: (r: Response) => void = () => {};
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportSupplyCatalog": () => new Promise<Response>((resolve) => { finish = resolve; })
    });
    renderScreen();
    const panel = await startSupplyImport(user);

    expect(await screen.findByText(IMPORT_RUNNING)).not.toBeNull();
    expect(screen.getAllByText(IMPORT_RUNNING)).toHaveLength(1);
    const medications = screen.getByRole("region", { name: TITLE });
    expect(within(medications).getByText(IMPORT_RUNNING)).not.toBeNull();
    expect(await disabled(medications, "importar o CATMAT")).toBe(true);
    expect(await disabled(medications, "importar as listas da Anvisa")).toBe(true);
    expect(await disabled(screen.getByRole("region", { name: OBM_SECTION }), "Importar OBM")).toBe(true);
    expect(await disabled(panel, "…")).toBe(true);

    finish(reply(200, { data: { importSupplyCatalog: { ok: true, releaseId: "s2", added: 3, changed: 0, removed: 0, errors: [] } } }));
    expect(await within(panel).findByText("Catálogo de materiais importado: 3 entraram, 0 mudaram, 0 saíram.")).not.toBeNull();
    expect(calls(fetchMock, "mutation ImportSupplyCatalog")).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText(IMPORT_RUNNING)).toBeNull());
    expect(await disabled(medications, "importar o CATMAT")).toBe(false);
    expect(await disabled(screen.getByRole("region", { name: OBM_SECTION }), "Importar OBM")).toBe(false);
  });

  it("com o CATMAT ou a Anvisa pendente, o de materiais fica desabilitado", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportMedicationCatalog": () => new Promise<Response>(() => {})
    });
    renderScreen();
    const panel = await screen.findByRole("region", { name: SUPPLY_TITLE });
    expect(await disabled(panel, "Importar catálogo de materiais")).toBe(false);
    await user.click(await screen.findByRole("button", { name: "importar o CATMAT" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar o CATMAT agora" }));
    await screen.findByRole("status");
    expect(await disabled(panel, "Importar catálogo de materiais")).toBe(true);
    cleanup();

    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportAnvisaLists": () => new Promise<Response>(() => {})
    });
    renderScreen();
    await user.click(await screen.findByRole("button", { name: "importar as listas da Anvisa" }));
    await user.click(screen.getByRole("button", { name: "confirmar: importar as listas da Anvisa agora" }));
    await screen.findByRole("status");
    expect(await disabled(screen.getByRole("region", { name: SUPPLY_TITLE }), "Importar catálogo de materiais")).toBe(true);
  });

  it("com o OBM pendente, o de materiais fica desabilitado", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "mutation ImportObmCatalog": () => new Promise<Response>(() => {})
    });
    renderScreen();
    const { section } = await chooseAndType(user, obmFile(), "123456");
    await user.click(within(section).getByRole("button", { name: "Importar OBM" }));
    await screen.findByRole("status");
    expect(await disabled(screen.getByRole("region", { name: SUPPLY_TITLE }), "Importar catálogo de materiais")).toBe(true);
  });

  it("ok: false com import_in_progress: a frase, no painel de materiais", async () => {
    const user = userEvent.setup();
    route(fetchMock, {
      "query MedicationCatalog": () => catalogReply(),
      "query SupplyCatalog": () => supplyCatalogReply({ currentRelease: SUPPLY_RELEASE, groupCounts: [], reviewItems: [] }),
      "mutation ImportSupplyCatalog": () => reply(200, { data: { importSupplyCatalog: {
        ok: false, releaseId: null, added: null, changed: null, removed: null,
        errors: [ { path: "catalog", message: "import_in_progress" } ]
      } } })
    });
    renderScreen();
    const panel = await startSupplyImport(user);
    expect((await within(panel).findByRole("alert")).textContent).toBe("já há uma importação em andamento — espere ela terminar");
    expect(within(panel).getByText("importado em 28/11/2026, 09:00 · 4.312 itens")).not.toBeNull();
  });

  it("api sem o 19c: o catálogo de medicamentos cai e o de materiais continua de pé", async () => {
    route(fetchMock, {
      "query MedicationCatalog": () => reply(200, {
        errors: [ {
          message: "Field 'medicationCatalog' doesn't exist on type 'Query'",
          extensions: { code: "undefinedField", typeName: "Query", fieldName: "medicationCatalog" }
        } ]
      }),
      "query SupplyCatalog": () => supplyCatalogReply({ currentRelease: SUPPLY_RELEASE, groupCounts: [ { group: "lancet", count: 12 } ], reviewItems: [] })
    });
    renderScreen();
    const medications = screen.getByRole("region", { name: TITLE });
    expect((await within(medications).findByRole("alert")).textContent)
      .toMatch(/o api do módulo 19c precisa subir antes do maintenance/);
    const panel = screen.getByRole("region", { name: SUPPLY_TITLE });
    expect(await within(panel).findByText("importado em 28/11/2026, 09:00 · 4.312 itens")).not.toBeNull();
    expect(within(panel).getByText("lanceta: 12")).not.toBeNull();
    expect(await disabled(panel, "Importar catálogo de materiais")).toBe(false);
    expect(within(panel).queryByRole("alert")).toBeNull();
  });
});
