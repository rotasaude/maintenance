import { describe, expect, it } from "vitest";
import {
  OBM_FILE_TOO_LARGE, OBM_MAX_BYTES, OBM_OLD_API, REVIEW_PAGE, anvisaImportText, catalogImportText, countText, importErrorText,
  obmImportErrorText, obmImportText, parseStatusView, rejectedLineText, releaseText, reviewNote
} from "./medications";

describe("countText", () => {
  it("formata em pt-BR e nulo vira travessão", () => {
    expect(countText(6778)).toBe("6.778");
    expect(countText(0)).toBe("0");
    expect(countText(null)).toBe("—");
    expect(countText(undefined)).toBe("—");
  });
});

describe("releaseText", () => {
  it("resume a versão atual", () => {
    expect(releaseText({ id: "r1", importedAt: "2026-10-09T12:00:00Z", itemsCount: 6778, hiddenCount: 312 }))
      .toBe("importado em 09/10/2026, 09:00 · 6.778 itens · 312 ocultos para revisão");
  });

  it("sem importação ainda: diz o que isso significa", () => {
    expect(releaseText(null)).toBe("nenhuma importação ainda — até a primeira, a receita só aceita texto livre");
    expect(releaseText(undefined)).toBe("nenhuma importação ainda — até a primeira, a receita só aceita texto livre");
  });
});

describe("parseStatusView", () => {
  it("ok, para revisar e desconhecido cru", () => {
    expect(parseStatusView("ok")).toEqual({ label: "entendido", tone: "ok" });
    expect(parseStatusView("review")).toEqual({ label: "para revisar", tone: "warn" });
    expect(parseStatusView("ambiguous")).toEqual({ label: "ambiguous", tone: "neutral" });
  });
});

describe("reviewNote", () => {
  it("aviso de lista truncada", () => {
    expect(REVIEW_PAGE).toBe(50);
    expect(reviewNote(50, 312)).toBe("mostrando 50 de 312 itens ocultos");
    expect(reviewNote(12, 12)).toBeNull();
    expect(reviewNote(0, 0)).toBeNull();
  });
});

describe("importErrorText", () => {
  it("erros da importação: conhecidos traduzidos, desconhecido cru", () => {
    expect(importErrorText([ { path: "catalog", message: "source_unavailable" } ]))
      .toBe("o Compras.gov não respondeu — nada mudou; tente de novo mais tarde");
    expect(importErrorText([ { message: "incomplete_source" } ]))
      .toBe("o Compras.gov devolveu menos itens do que anunciou — nada mudou; tente de novo mais tarde");
    expect(importErrorText([ { message: "suspicious_drop" } ]))
      .toBe("o CATMAT veio com menos da metade dos itens ativos — nada mudou; confira a fonte antes de importar de novo");
    expect(importErrorText([ { message: "invalid_file" } ])).toBe("um arquivo das listas da Anvisa está inválido — nada mudou");
    expect(importErrorText([ { message: "import_failed" } ])).toBe("a importação falhou — nada mudou");
    expect(importErrorText([ { message: "import_in_progress" } ])).toBe("já há uma importação em andamento — espere ela terminar");
    expect(importErrorText([ { message: "parser_crashed" } ])).toBe("parser_crashed");
    expect(importErrorText([ { message: "import_in_progress" }, { message: "outra coisa" } ]))
      .toBe("já há uma importação em andamento — espere ela terminar; outra coisa");
    expect(importErrorText([])).toBe("não foi possível concluir — tente de novo");
  });
});

describe("catalogImportText", () => {
  it("resultado do CATMAT: entraram, mudaram, saíram; com saída, explica", () => {
    expect(catalogImportText({ ok: true, releaseId: "r2", added: 40, changed: 7, removed: 0, errors: [] }))
      .toBe("Catálogo importado: 40 entraram, 7 mudaram, 0 saíram.");
    expect(catalogImportText({ ok: true, releaseId: "r2", added: 1203, changed: 0, removed: 12, errors: [] }))
      .toBe("Catálogo importado: 1.203 entraram, 0 mudaram, 12 saíram. Os que saíram deixam de aparecer na busca da receita; receitas já emitidas não mudam.");
  });

  it("contagem nula vira travessão; recusa diz o motivo", () => {
    expect(catalogImportText({ ok: true, releaseId: null, added: null, changed: null, removed: null, errors: [] }))
      .toBe("Catálogo importado: — entraram, — mudaram, — saíram.");
    expect(catalogImportText({ ok: false, errors: [ { message: "source_unavailable" } ] }))
      .toBe("o Compras.gov não respondeu — nada mudou; tente de novo mais tarde");
  });
});

describe("anvisaImportText", () => {
  it("diz quantos foram marcados, ou o motivo da recusa", () => {
    expect(anvisaImportText({ ok: true, antimicrobials: 118, controlled: 402, errors: [] }))
      .toBe("Listas da Anvisa importadas: 118 antimicrobianos (IN 360/2025) e 402 controlados (Portaria 344) marcados no catálogo.");
    expect(anvisaImportText({ ok: false, errors: [ { message: "invalid_file" } ] }))
      .toBe("um arquivo das listas da Anvisa está inválido — nada mudou");
  });
});

describe("OBM", () => {
  it("teto em bytes decodificados e as frases fixas", () => {
    expect(OBM_MAX_BYTES).toBe(5_000_000);
    expect(OBM_FILE_TOO_LARGE).toBe("o arquivo passa de 5 MB");
    expect(OBM_OLD_API).toBe("o api ainda não tem a carga do OBM: suba o api do módulo 27b antes do maintenance");
  });

  it("obmImportText: tudo 1, no singular", () => {
    expect(obmImportText({ ok: true, added: 1, changed: 1, deactivated: 1, vmpLinked: 1, unmatched: 1, errors: [] }))
      .toBe("OBM importado: 1 entrou, 1 mudou, 1 desativada, 1 medicamento ligado ao VMP. " +
        "O AMPP passa a ser escolhido entre as apresentações de cada VMP. " +
        "1 apresentação sem item no catálogo vai para a lista de revisão.");
  });

  it("obmImportText: tudo acima de 1, no plural", () => {
    expect(obmImportText({ ok: true, added: 1203, changed: 7, deactivated: 2, vmpLinked: 980, unmatched: 14, errors: [] }))
      .toBe("OBM importado: 1.203 entraram, 7 mudaram, 2 desativadas, 980 medicamentos ligados ao VMP. " +
        "O AMPP passa a ser escolhido entre as apresentações de cada VMP. " +
        "14 apresentações sem item no catálogo vão para a lista de revisão.");
  });

  it("obmImportText: misto, as contagens zero ficam de fora", () => {
    expect(obmImportText({ ok: true, added: 0, changed: 3, deactivated: 0, vmpLinked: 1, unmatched: 0, errors: [] }))
      .toBe("OBM importado: 3 mudaram, 1 medicamento ligado ao VMP. O AMPP passa a ser escolhido entre as apresentações de cada VMP.");
    expect(obmImportText({ ok: true, added: 0, changed: 0, deactivated: 0, vmpLinked: 0, unmatched: 5, errors: [] }))
      .toBe("OBM importado. O AMPP passa a ser escolhido entre as apresentações de cada VMP. " +
        "5 apresentações sem item no catálogo vão para a lista de revisão.");
  });

  it("obmImportText: tudo zero, nenhuma mudança", () => {
    expect(obmImportText({ ok: true, added: 0, changed: 0, deactivated: 0, vmpLinked: 0, unmatched: 0, errors: [] }))
      .toBe("OBM importado: nenhuma mudança");
  });

  it("obmImportText: contagem nula (não esperada no ok) aparece como travessão, nunca null", () => {
    expect(obmImportText({ ok: true, added: null, changed: 2, deactivated: 0, vmpLinked: 0, unmatched: 0, errors: [] }))
      .toBe("OBM importado: — entraram, 2 mudaram. O AMPP passa a ser escolhido entre as apresentações de cada VMP.");
  });

  it("obmImportText recusado: as frases do OBM, o resto pelo importErrorText, desconhecido cru", () => {
    expect(obmImportText({ ok: false, errors: [ { path: "file", message: "invalid_file" } ] }))
      .toBe("o arquivo do OBM está inválido (UTF-8, cabeçalho, AMPP ou VMP) — nada mudou");
    expect(obmImportText({ ok: false, errors: [ { path: "file", message: "suspicious_drop" } ] }))
      .toBe("o arquivo do OBM veio com menos da metade das apresentações ativas — nada mudou; confira a fonte");
    expect(obmImportText({ ok: false, errors: [ { path: "file", message: "file_too_large" } ] })).toBe("o arquivo passa de 5 MB");
    expect(obmImportErrorText([ { message: "import_in_progress" }, { message: "algo_novo" } ]))
      .toBe("já há uma importação em andamento — espere ela terminar; algo_novo");
    expect(obmImportErrorText([])).toBe("não foi possível concluir — tente de novo");
    // As frases do CATMAT e da Anvisa não mudam.
    expect(importErrorText([ { message: "invalid_file" } ])).toBe("um arquivo das listas da Anvisa está inválido — nada mudou");
  });

  it("rejectedLineText: linha, coluna e o código; sem coluna, sem ', coluna'; desconhecido cru", () => {
    expect(rejectedLineText({ line: 12, column: "ampp", code: "invalid" })).toBe("linha 12, coluna ampp: valor fora do formato");
    expect(rejectedLineText({ line: 3, column: "descricao", code: "missing" })).toBe("linha 3, coluna descricao: vazio");
    expect(rejectedLineText({ line: 3, column: "descricao", code: "too_long" })).toBe("linha 3, coluna descricao: texto longo demais");
    expect(rejectedLineText({ line: 9, column: "ampp", code: "duplicate" })).toBe("linha 9, coluna ampp: repetido em outra linha");
    expect(rejectedLineText({ line: 1, column: "vmp", code: "missing_column" })).toBe("linha 1, coluna vmp: coluna ausente no cabeçalho");
    expect(rejectedLineText({ line: 1, column: "vmp", code: "duplicate_header" })).toBe("linha 1, coluna vmp: coluna repetida no cabeçalho");
    expect(rejectedLineText({ line: 1, column: null, code: "not_utf8" })).toBe("linha 1: o arquivo não está em UTF-8");
    expect(rejectedLineText({ line: 1, column: null, code: "empty_file" })).toBe("linha 1: arquivo vazio");
    expect(rejectedLineText({ line: 1, column: null, code: "no_rows" })).toBe("linha 1: nenhuma linha de dados");
    expect(rejectedLineText({ line: 1, column: null, code: "malformed_csv" })).toBe("linha 1: CSV malformado (aspas ou separador)");
    expect(rejectedLineText({ line: 40, code: "weird_thing" })).toBe("linha 40: weird_thing");
  });
});
