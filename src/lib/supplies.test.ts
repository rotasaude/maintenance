import { describe, expect, it } from "vitest";
import { GROUP_LABELS, groupCountsText, groupLabel, supplyImportText, supplyReleaseText } from "./supplies";

describe("groupLabel", () => {
  it("rótulo da tabela e desconhecido cru", () => {
    expect(groupLabel("ostomy_bag")).toBe("bolsa de estomia");
    expect(groupLabel("other")).toBe("outro material");
    expect(groupLabel("catheter")).toBe("catheter");
    expect(Object.keys(GROUP_LABELS)).toEqual([
      "glucose_strip", "lancet", "insulin_syringe", "pen_needle", "ostomy_bag", "ostomy_accessory", "other"
    ]);
  });
});

describe("groupCountsText", () => {
  it("na ordem da tabela, desconhecido no fim e cru", () => {
    expect(groupCountsText([
      { group: "lancet", count: 12 }, { group: "glucose_strip", count: 40 }, { group: "catheter", count: 3 }
    ])).toBe("tira de glicemia: 40 · lanceta: 12 · catheter: 3");
  });

  it("grupo com 0 aparece com 0 (o api manda todos os grupos conhecidos)", () => {
    expect(groupCountsText([
      { group: "other", count: 5 }, { group: "ostomy_accessory", count: 0 }, { group: "glucose_strip", count: 1203 }
    ])).toBe("tira de glicemia: 1.203 · acessório de estomia: 0 · outro material: 5");
  });

  it("lista vazia ou todos com 0: nenhum material ativo", () => {
    expect(groupCountsText([])).toBe("nenhum material ativo");
    expect(groupCountsText([ { group: "glucose_strip", count: 0 }, { group: "other", count: 0 } ])).toBe("nenhum material ativo");
  });
});

describe("supplyReleaseText", () => {
  it("sem versão: diz o que isso significa", () => {
    expect(supplyReleaseText(null)).toBe("nenhuma importação ainda — até a primeira, a farmácia não acha material nas entradas");
    expect(supplyReleaseText(undefined)).toBe("nenhuma importação ainda — até a primeira, a farmácia não acha material nas entradas");
  });

  it("com versão: quando e quantos; ocultos só acima de 0", () => {
    expect(supplyReleaseText({ id: "s1", importedAt: "2026-11-28T12:00:00Z", itemsCount: 4312, hiddenCount: 0 }))
      .toBe("importado em 28/11/2026, 09:00 · 4.312 itens");
    expect(supplyReleaseText({ id: "s1", importedAt: "2026-11-28T12:00:00Z", itemsCount: 4312, hiddenCount: 3 }))
      .toBe("importado em 28/11/2026, 09:00 · 4.312 itens · 3 ocultos da busca");
  });
});

describe("supplyImportText", () => {
  it("ok sem saída", () => {
    expect(supplyImportText({ ok: true, releaseId: "s2", added: 40, changed: 7, removed: 0, errors: [] }))
      .toBe("Catálogo de materiais importado: 40 entraram, 7 mudaram, 0 saíram.");
  });

  it("ok com saída: diz o que acontece com os que saíram", () => {
    expect(supplyImportText({ ok: true, releaseId: "s2", added: 1, changed: 0, removed: 2, errors: [] }))
      .toBe("Catálogo de materiais importado: 1 entraram, 0 mudaram, 2 saíram. " +
        "Os que saíram deixam de aparecer nas entradas; lotes já recebidos não mudam.");
  });

  it("ok com contagem nula: travessão, nunca null", () => {
    expect(supplyImportText({ ok: true, errors: [] })).toBe("Catálogo de materiais importado: — entraram, — mudaram, — saíram.");
  });

  it("suspicious_drop: a guarda é por classe", () => {
    expect(supplyImportText({ ok: false, errors: [ { message: "suspicious_drop" } ] })).toBe(
      "uma das classes do CATMAT (6515 ou 6550) veio com menos da metade dos itens ativos — nada mudou; confira a fonte antes de importar de novo"
    );
  });

  it("as outras recusas usam as frases do CATMAT; desconhecido cru", () => {
    expect(supplyImportText({ ok: false, errors: [ { path: "catalog", message: "source_unavailable" } ] }))
      .toBe("o Compras.gov não respondeu — nada mudou; tente de novo mais tarde");
    expect(supplyImportText({ ok: false, errors: [ { path: "catalog", message: "incomplete_source" } ] }))
      .toBe("o Compras.gov devolveu menos itens do que anunciou — nada mudou; tente de novo mais tarde");
    expect(supplyImportText({ ok: false, errors: [ { path: "catalog", message: "import_failed" } ] }))
      .toBe("a importação falhou — nada mudou");
    expect(supplyImportText({ ok: false, errors: [ { path: "catalog", message: "import_in_progress" } ] }))
      .toBe("já há uma importação em andamento — espere ela terminar");
    expect(supplyImportText({ ok: false, errors: [ { path: "catalog", message: "weird_thing" } ] })).toBe("weird_thing");
    expect(supplyImportText({ ok: false, errors: [] })).toBe("não foi possível concluir — tente de novo");
  });
});
