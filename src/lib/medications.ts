// Regras de exibição do catálogo de medicamentos da plataforma (módulo 19c,
// F-19.16; spec §3; contrato §8). O catálogo vem do CATMAT (classe 6505,
// Compras.gov) e as marcas de antimicrobiano e controlado das listas da
// Anvisa; quem importa, compara e decide o que fica oculto é o api. Aqui só
// se traduz o que ele devolveu. Valor desconhecido aparece cru; nulo vira "—".
import type { Tone } from "../theme/tokens";
import { fmtWhen } from "./analytics";

export const REVIEW_PAGE = 50;
// Códigos de recusa de um api que ainda não tem o campo (catálogo de medicamentos e de materiais).
export const OLD_API_CODES = new Set([ "undefinedField" ]);

export type ReleaseView = { id: string; importedAt: string; itemsCount: number; hiddenCount: number };
export type ReviewItemView = { catmatCode: number; sourceDescription: string; parseStatus: string };
export type ImportErrorView = { path?: string | null; message: string };
export type CatalogImportView = {
  ok: boolean; releaseId?: string | null; added?: number | null; changed?: number | null; removed?: number | null;
  errors: ImportErrorView[];
};
export type AnvisaImportView = { ok: boolean; antimicrobials?: number | null; controlled?: number | null; errors: ImportErrorView[] };

export const IMPORT_RUNNING = "importando… pode levar alguns minutos — não feche esta aba";

const counter = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

export function countText(n: number | null | undefined): string {
  return typeof n === "number" ? counter.format(n) : "—";
}

export function releaseText(r: ReleaseView | null | undefined): string {
  if (!r) return "nenhuma importação ainda — até a primeira, a receita só aceita texto livre";
  return `importado em ${fmtWhen(r.importedAt)} · ${countText(r.itemsCount)} itens · ${countText(r.hiddenCount)} ocultos para revisão`;
}

const PARSE_STATUS: Record<string, { label: string; tone: Tone }> = {
  ok: { label: "entendido", tone: "ok" },
  review: { label: "para revisar", tone: "warn" }
};

export function parseStatusView(status: string): { label: string; tone: Tone } {
  return PARSE_STATUS[status] ?? { label: status, tone: "neutral" };
}

export function reviewNote(shown: number, hidden: number): string | null {
  return hidden > shown ? `mostrando ${countText(shown)} de ${countText(hidden)} itens ocultos` : null;
}

// Códigos do api (Medications::CatalogImport / AnvisaImport; path catalog|lists); desconhecido aparece cru.
const IMPORT_ERRORS: Record<string, string> = {
  source_unavailable: "o Compras.gov não respondeu — nada mudou; tente de novo mais tarde",
  incomplete_source: "o Compras.gov devolveu menos itens do que anunciou — nada mudou; tente de novo mais tarde",
  suspicious_drop: "o CATMAT veio com menos da metade dos itens ativos — nada mudou; confira a fonte antes de importar de novo",
  invalid_file: "um arquivo das listas da Anvisa está inválido — nada mudou",
  import_failed: "a importação falhou — nada mudou",
  import_in_progress: "já há uma importação em andamento — espere ela terminar"
};

export function importErrorText(errors: ImportErrorView[]): string {
  if (errors.length === 0) return "não foi possível concluir — tente de novo";
  return errors.map((e) => IMPORT_ERRORS[e.message] ?? e.message).join("; ");
}

export function catalogImportText(r: CatalogImportView): string {
  if (!r.ok) return importErrorText(r.errors);
  const base = `Catálogo importado: ${countText(r.added)} entraram, ${countText(r.changed)} mudaram, ${countText(r.removed)} saíram.`;
  return (r.removed ?? 0) > 0
    ? `${base} Os que saíram deixam de aparecer na busca da receita; receitas já emitidas não mudam.`
    : base;
}

export function anvisaImportText(r: AnvisaImportView): string {
  if (!r.ok) return importErrorText(r.errors);
  return `Listas da Anvisa importadas: ${countText(r.antimicrobials)} antimicrobianos (IN 360/2025) e ` +
    `${countText(r.controlled)} controlados (Portaria 344) marcados no catálogo.`;
}

// --- OBM (módulo 27b; contrato Q12, Q47; pré-voo F-05..F-07) ---
// Carga por arquivo: VMP e apresentações (AMPP). O teto é o do api, em bytes
// DECODIFICADOS (obm_import.rb:20): 5.000.000, não 5 MiB. Igual ao teto passa.
export const OBM_MAX_BYTES = 5_000_000;
export const OBM_FILE_TOO_LARGE = "o arquivo passa de 5 MB"; // proposta
export const OBM_OLD_API = "o api ainda não tem a carga do OBM: suba o api do módulo 27b antes do maintenance"; // fixada pelo coordenador

export type ObmRejectedLineView = { line: number; column?: string | null; code: string };
export type ObmImportView = {
  ok: boolean; added?: number | null; changed?: number | null; deactivated?: number | null;
  vmpLinked?: number | null; unmatched?: number | null; errors: ImportErrorView[];
};
export type ObmPresentationView = { amppCode: string; vmpCode: string; catmatCode?: number | null; description: string };

// Recusas próprias do OBM (path "file"), todas propostas; o resto cai no importErrorText.
const OBM_IMPORT_ERRORS: Record<string, string> = {
  invalid_file: "o arquivo do OBM está inválido (UTF-8, cabeçalho, AMPP ou VMP) — nada mudou",
  suspicious_drop: "o arquivo do OBM veio com menos da metade das apresentações ativas — nada mudou; confira a fonte",
  file_too_large: OBM_FILE_TOO_LARGE
};

export function obmImportErrorText(errors: ImportErrorView[]): string {
  if (errors.length === 0) return importErrorText([]);
  return errors.map((e) => OBM_IMPORT_ERRORS[e.message] ?? importErrorText([ e ])).join("; ");
}

// Uma contagem com singular e plural de verdade; zero fica de fora. Nulo (não
// esperado num ok) aparece como travessão, no plural, nunca some nem vira "null".
function counted(n: number | null | undefined, one: string, many: string): string | null {
  if (n === 0) return null;
  return n === 1 ? `1 ${one}` : `${countText(n)} ${many}`;
}

// Frases propostas (exceto a do AMPP, mantida como está pelo coordenador).
export function obmImportText(r: ObmImportView): string {
  if (!r.ok) return obmImportErrorText(r.errors);
  const parts = [
    counted(r.added, "entrou", "entraram"), // proposta
    counted(r.changed, "mudou", "mudaram"), // proposta
    counted(r.deactivated, "desativada", "desativadas"), // proposta
    counted(r.vmpLinked, "medicamento ligado ao VMP", "medicamentos ligados ao VMP") // proposta
  ].filter((p): p is string => p !== null);
  const review = counted(r.unmatched,
    "apresentação sem item no catálogo vai para a lista de revisão", // proposta
    "apresentações sem item no catálogo vão para a lista de revisão"); // proposta
  if (parts.length === 0 && review === null) return "OBM importado: nenhuma mudança"; // proposta
  const head = parts.length > 0 ? `OBM importado: ${parts.join(", ")}.` : "OBM importado."; // proposta
  const ampp = "O AMPP passa a ser escolhido entre as apresentações de cada VMP.";
  return [ head, ampp, review === null ? null : `${review}.` ].filter(Boolean).join(" ");
}

// Códigos curtos da linha recusada (Q47; obm_import.rb), todas as frases propostas.
// Nenhum conteúdo de célula vem do api: só linha, coluna do mapa e código.
const REJECTED_LINE_CODES: Record<string, string> = {
  invalid: "valor fora do formato",
  missing: "vazio",
  too_long: "texto longo demais",
  duplicate: "repetido em outra linha",
  missing_column: "coluna ausente no cabeçalho",
  duplicate_header: "coluna repetida no cabeçalho",
  not_utf8: "o arquivo não está em UTF-8",
  empty_file: "arquivo vazio",
  no_rows: "nenhuma linha de dados",
  malformed_csv: "CSV malformado (aspas ou separador)"
};

export function rejectedLineText(r: ObmRejectedLineView): string {
  const where = r.column ? `linha ${r.line}, coluna ${r.column}` : `linha ${r.line}`;
  return `${where}: ${REJECTED_LINE_CODES[r.code] ?? r.code}`;
}
