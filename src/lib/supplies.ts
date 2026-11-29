// Regras de exibição do catálogo de materiais da plataforma (módulo 27; contrato
// §2, §8, Q6, Q16, Q33). O catálogo vem do CATMAT, classes 6515 e 6550
// (Compras.gov). O grupo de cada material sai de uma regra sobre o PDM, no YAML
// do api. A unidade fica "a conferir" (`unitReview`) quando a PDM não tem
// unidade, quando não há "UNIDADE" entre várias opções ou quando o nome
// escolhido passa de 20 caracteres. Quem importa, agrupa e marca é o api; aqui
// só se traduz o que ele devolveu. Valor desconhecido aparece cru; nulo vira "—".
// Frases que o contrato não fixa são PROPOSTAS (pré-voo §5, aprovadas na Q33).
import { fmtWhen } from "./analytics";
import { countText, importErrorText, type ImportErrorView } from "./medications";

export type SupplyReleaseView = { id: string; importedAt: string; itemsCount: number; hiddenCount: number };
export type SupplyGroupCountView = { group: string; count: number };
export type SupplyReviewItemView = {
  catmatCode: number; classCode: number; pdmName: string; description: string;
  supplyUnit: string; unitReview: boolean; group: string; sigtapCode?: string | null;
};
export type SupplyImportView = {
  ok: boolean; releaseId?: string | null; added?: number | null; changed?: number | null; removed?: number | null;
  errors: ImportErrorView[];
};

// Ordem da tabela = ordem da tela.
export const GROUP_LABELS: Record<string, string> = {
  glucose_strip: "tira de glicemia",
  lancet: "lanceta",
  insulin_syringe: "seringa de insulina",
  pen_needle: "agulha de caneta",
  ostomy_bag: "bolsa de estomia",
  ostomy_accessory: "acessório de estomia",
  other: "outro material"
};
const GROUP_ORDER = Object.keys(GROUP_LABELS);

export function groupLabel(group: string): string {
  return GROUP_LABELS[group] ?? group;
}

export const NO_ACTIVE_SUPPLY = "nenhum material ativo";

// O api manda todos os grupos conhecidos, também os com 0 (Q33): o 0 aparece.
// Sem nenhum material ativo (lista vazia ou tudo 0), uma frase só.
export function groupCountsText(counts: SupplyGroupCountView[]): string {
  if (counts.every((c) => c.count === 0)) return NO_ACTIVE_SUPPLY;
  const rank = (group: string) => {
    const i = GROUP_ORDER.indexOf(group);
    return i === -1 ? GROUP_ORDER.length : i;
  };
  return [ ...counts ]
    .sort((a, b) => rank(a.group) - rank(b.group))
    .map((c) => `${groupLabel(c.group)}: ${countText(c.count)}`)
    .join(" · ");
}

// A carga ainda não oculta material (A3): os ocultos só aparecem acima de 0.
export function supplyReleaseText(r: SupplyReleaseView | null | undefined): string {
  if (!r) return "nenhuma importação ainda — até a primeira, a farmácia não acha material nas entradas";
  const base = `importado em ${fmtWhen(r.importedAt)} · ${countText(r.itemsCount)} itens`;
  return r.hiddenCount > 0 ? `${base} · ${countText(r.hiddenCount)} ocultos da busca` : base;
}

// Recusas próprias dos materiais (path "catalog"); o resto cai no importErrorText.
// A guarda de queda é por classe (I6): uma classe que volta com menos da metade
// dos ativos dela recusa a carga.
const SUPPLY_IMPORT_ERRORS: Record<string, string> = {
  suspicious_drop: "uma das classes do CATMAT (6515 ou 6550) veio com menos da metade dos itens ativos — nada mudou; " +
    "confira a fonte antes de importar de novo"
};

function supplyImportErrorText(errors: ImportErrorView[]): string {
  if (errors.length === 0) return importErrorText([]);
  return errors.map((e) => SUPPLY_IMPORT_ERRORS[e.message] ?? importErrorText([ e ])).join("; ");
}

export function supplyImportText(r: SupplyImportView): string {
  if (!r.ok) return supplyImportErrorText(r.errors);
  const base = `Catálogo de materiais importado: ${countText(r.added)} entraram, ${countText(r.changed)} mudaram, ` +
    `${countText(r.removed)} saíram.`;
  return (r.removed ?? 0) > 0
    ? `${base} Os que saíram deixam de aparecer nas entradas; lotes já recebidos não mudam.`
    : base;
}
