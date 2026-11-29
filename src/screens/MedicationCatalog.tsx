// src/screens/MedicationCatalog.tsx
// Catálogo de medicamentos da plataforma (módulo 19c, F-19.16; spec §3 e §7
// "Maintenance"; contrato §8). Vale para TODAS as cidades do ambiente: o api
// traz o CATMAT (classe 6505) da API aberta do Compras.gov, compara com a
// versão atual (entrou/mudou/saiu) e esconde da busca da receita o item que o
// analisador não entendeu; as listas da Anvisa marcam antimicrobiano (IN 360/2025)
// e controlado (Portaria 344). Uma importação por vez.
//
// Consulta PRÓPRIA, como o quadro de assinatura do 19b: contra um api sem o
// 19c a validação recusa o documento inteiro, e só esta tela cai.
//
// Módulo 27b (Q12, Q47): "Importar OBM" por arquivo, com step-up de TOTP. O
// File e o base64 vivem só em variáveis locais do envio (nunca em estado, no
// queryClient, em URL, no console ou em storage), e o nome do arquivo não vai
// ao api. O envio chama `gql` direto, sem useMutation, para o código e o
// arquivo nunca irem ao cache de mutations (pré-voo F-08). A lista de revisão
// do OBM tem consulta própria, ligada só a pedido: contra um api sem o 27b,
// só a seção do OBM cai. Frases que o contrato não fixa são PROPOSTAS.
//
// Módulo 27 (pré-voo P4, T2-2): o catálogo de materiais é um painel com
// consulta própria, montado fora do `catalog &&` (um api sem o 19c não o
// derruba). Uma importação por vez entre as quatro (CATMAT, Anvisa, OBM e
// materiais), só na tela: o api não trava medicamentos contra materiais.
import { useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gql } from "../lib/api";
import { graphql } from "../gql";
import { GraphQLRefusal, RequestRejected } from "../lib/errors";
import { fileTooLarge, readFileBase64 } from "../lib/files";
import {
  IMPORT_RUNNING, OBM_FILE_TOO_LARGE, OBM_MAX_BYTES, OBM_OLD_API, REVIEW_PAGE, anvisaImportText, catalogImportText, importErrorText,
  obmImportErrorText, obmImportText, parseStatusView, rejectedLineText, releaseText, reviewNote,
  type ObmPresentationView, type ObmRejectedLineView, type ReviewItemView
} from "../lib/medications";
import { Panel } from "../components/Panel";
import { Button } from "../components/Button";
import { ConfirmButton } from "../components/ConfirmButton";
import { Field } from "../components/Field";
import { Tag } from "../components/Tag";
import { DataTable } from "../components/DataTable";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { STEP_UP_CODE, STEP_UP_CODE_HELP_TEXT, StepUpCodeError } from "../components/StepUpCode";
import { CODE_MISSING_TEXT } from "./NotifiableDiseaseListForm";
import { SupplyCatalogPanel } from "./SupplyCatalogPanel";

const MedicationCatalogQuery = graphql(`
  query MedicationCatalog($first: Int!) {
    medicationCatalog {
      currentRelease { id importedAt itemsCount hiddenCount }
      reviewItems(first: $first) { catmatCode sourceDescription parseStatus }
    }
  }
`);

const ImportMedicationCatalogMutation = graphql(`
  mutation ImportMedicationCatalog {
    importMedicationCatalog { ok releaseId added changed removed errors { path message } }
  }
`);

const ImportAnvisaListsMutation = graphql(`
  mutation ImportAnvisaLists {
    importAnvisaLists { ok antimicrobials controlled errors { path message } }
  }
`);

// Pré-voo F-10: UMA operação `mutation`, UM campo de raiz, sem fragmento nem
// __typename, variável `$fileBase64` (corpo acima de 64 KB e timeout de 300 s).
const ImportObmCatalogMutation = graphql(`
  mutation ImportObmCatalog($fileBase64: String!, $code: String!) {
    importObmCatalog(fileBase64: $fileBase64, code: $code) {
      ok added changed deactivated vmpLinked unmatched errors { path message } rejectedLines { line column code }
    }
  }
`);

const ObmUnmatchedQuery = graphql(`
  query ObmUnmatched {
    medicationCatalog { obmUnmatched(first: 50) { amppCode vmpCode catmatCode description } }
  }
`);

const TITLE = "Catálogo de medicamentos — CATMAT, classe 6505 (todas as cidades do ambiente)";
const QUERY_KEY = [ "platform", "medicationCatalog" ];
const OBM_UNMATCHED_KEY = [ "platform", "obmUnmatched" ];
const OBM_TITLE = "OBM — VMP e apresentações (AMPP)"; // proposta
const OBM_PAGE = 50;
const OLD_API_CODES = new Set([ "undefinedField" ]);

function requestErrorText(err: unknown): string {
  if (err instanceof GraphQLRefusal && OLD_API_CODES.has(err.code)) {
    return "esta API ainda não tem o catálogo de medicamentos — o api do módulo 19c precisa subir antes do maintenance";
  }
  return err instanceof Error ? err.message : "erro inesperado"; // proposta
}

type Outcome = { tone: "done" | "failed"; text: string };

export function MedicationCatalog() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => gql(MedicationCatalogQuery, { first: REVIEW_PAGE }),
    staleTime: Infinity
  });
  const [ outcome, setOutcome ] = useState<Outcome | null>(null);

  function settle(text: string, ok: boolean) {
    setOutcome({ tone: ok ? "done" : "failed", text });
    if (ok) void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }

  // Recusa do envelope (FORBIDDEN, …): o payload vem nulo e o motivo em `errors`.
  function refused(fieldErrors: GraphQLRefusal[]): string {
    const refusal = fieldErrors[0];
    return refusal ? `${refusal.code} — ${refusal.message}` : importErrorText([]);
  }

  const catalogImport = useMutation({
    mutationFn: () => gql(ImportMedicationCatalogMutation),
    onMutate: () => setOutcome(null),
    onSuccess: ({ data, fieldErrors }) => {
      const payload = data?.importMedicationCatalog ?? null;
      if (!payload) { settle(refused(fieldErrors), false); return; }
      settle(catalogImportText(payload), payload.ok);
    },
    // Rede/timeout: o api pode ter concluído; relê a versão atual mesmo assim.
    onError: (err) => {
      settle(requestErrorText(err), false);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    }
  });

  const anvisaImport = useMutation({
    mutationFn: () => gql(ImportAnvisaListsMutation),
    onMutate: () => setOutcome(null),
    onSuccess: ({ data, fieldErrors }) => {
      const payload = data?.importAnvisaLists ?? null;
      if (!payload) { settle(refused(fieldErrors), false); return; }
      settle(anvisaImportText(payload), payload.ok);
    },
    // Rede/timeout: o api pode ter concluído; relê a versão atual mesmo assim.
    onError: (err) => {
      settle(requestErrorText(err), false);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    }
  });

  const [ obmBusy, setObmBusy ] = useState(false);
  const [ supplyBusy, setSupplyBusy ] = useState(false);
  const medicationRunning = catalogImport.isPending || anvisaImport.isPending;
  const running = medicationRunning || obmBusy || supplyBusy;
  const catalog = query.data?.data?.medicationCatalog ?? null;
  const fieldError = query.data?.fieldErrors[0];
  const review: ReviewItemView[] = catalog?.reviewItems ?? [];
  const note = catalog?.currentRelease ? reviewNote(review.length, catalog.currentRelease.hiddenCount) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <section aria-label={TITLE}>
        <Panel title={TITLE} actions={<Button onClick={() => { setOutcome(null); void query.refetch(); }} busy={query.isFetching}>atualizar</Button>}>
          <p style={muted}>
            A importação traz o CATMAT da API aberta do Compras.gov e diz o que entrou, mudou e saiu. Item que o analisador não
            entende fica oculto na busca da receita e aparece em "Itens para revisar". As listas da Anvisa marcam antimicrobianos
            (receita em papel, 2 vias) e controlados (bloqueados até o 19d).
          </p>
          {query.isPending && <p>carregando…</p>}
          {query.isError && <ErrorState message={requestErrorText(query.error)} />}
          {fieldError && <ErrorState message={`${fieldError.code} — ${fieldError.message}`} />}
          {catalog && <p style={{ margin: 0, fontSize: 12.5 }}>{releaseText(catalog.currentRelease)}</p>}
          {catalog && (
            <div style={row}>
              <ConfirmButton
                label="importar o CATMAT"
                confirmLabel="confirmar: importar o CATMAT agora"
                busy={catalogImport.isPending}
                disabled={running}
                onConfirm={() => catalogImport.mutate()}
              />
              <ConfirmButton
                label="importar as listas da Anvisa"
                confirmLabel="confirmar: importar as listas da Anvisa agora"
                busy={anvisaImport.isPending}
                disabled={running}
                onConfirm={() => anvisaImport.mutate()}
              />
            </div>
          )}
          {running && <p role="status" style={{ margin: 0, fontSize: 12.5, fontWeight: 600 }}>{IMPORT_RUNNING}</p>}
          {outcome?.tone === "done" && <p role="status" style={{ margin: 0, fontSize: 12.5, color: "var(--ok)" }}>{outcome.text}</p>}
          {outcome?.tone === "failed" && <ErrorState message={outcome.text} />}
        </Panel>
      </section>

      {catalog && (
        <ObmImport blocked={medicationRunning || supplyBusy} onBusy={setObmBusy}
          onImported={() => void queryClient.invalidateQueries({ queryKey: QUERY_KEY })} />
      )}

      {catalog && (
        <section aria-label="Itens para revisar">
          <Panel title="Itens para revisar">
            {note && <p style={muted}>{note}</p>}
            {review.length === 0 ? <EmptyState message="nenhum item para revisar" /> : (
              <DataTable<ReviewItemView>
                columns={[
                  { key: "catmatCode", label: "CATMAT", render: (i) => String(i.catmatCode) },
                  { key: "sourceDescription", label: "Descrição de origem", render: (i) => i.sourceDescription },
                  {
                    key: "parseStatus", label: "Situação",
                    render: (i) => {
                      const s = parseStatusView(i.parseStatus);
                      return <Tag tone={s.tone}>{s.label}</Tag>;
                    }
                  }
                ]}
                rows={review}
                rowKey={(i) => i.catmatCode}
              />
            )}
          </Panel>
        </section>
      )}

      <SupplyCatalogPanel disabled={medicationRunning || obmBusy} onRunningChange={setSupplyBusy} />
    </div>
  );
}

function obmRequestErrorText(err: unknown): string {
  if (err instanceof GraphQLRefusal && OLD_API_CODES.has(err.code)) return OBM_OLD_API;
  if (err instanceof RequestRejected && err.code === "http_413") return OBM_FILE_TOO_LARGE;
  return err instanceof Error ? err.message : "erro inesperado"; // proposta
}

const OBM_NO_FILE = "escolha o arquivo oficial do OBM"; // proposta
const OBM_INTRO = "O OBM traz o VMP de cada medicamento e as apresentações (AMPP) de cada fabricante, usados no envio à BNAFAR. " +
  "O portal não tem download automático: importe o arquivo oficial."; // proposta (do brief)
const OBM_FILE_LABEL = "Arquivo do OBM (.csv, até 5 MB)"; // proposta
const OBM_SHOW_UNMATCHED = "mostrar as apresentações sem correspondência"; // proposta (pré-voo F-07)
const OBM_UNMATCHED_TITLE = "Apresentações sem correspondência no catálogo"; // proposta
const OBM_UNMATCHED_EMPTY = "nenhuma apresentação sem correspondência"; // proposta
const obmUnmatchedTruncated = (n: number) => `mostrando as ${n} primeiras`; // proposta

type ObmImportProps = { blocked: boolean; onBusy(busy: boolean): void; onImported(): void };

// Seção "Importar OBM". Não é <form>: nenhum formulário de step-up dentro de outro.
function ObmImport({ blocked, onBusy, onImported }: ObmImportProps) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [ code, setCode ] = useState("");
  const [ busy, setBusy ] = useState(false);
  const busyRef = useRef(false);
  const [ codeError, setCodeError ] = useState<string | null>(null);
  const [ failure, setFailure ] = useState<string | null>(null);
  const [ rejectedLines, setRejectedLines ] = useState<ObmRejectedLineView[]>([]);
  const [ done, setDone ] = useState<string | null>(null);
  const [ showUnmatched, setShowUnmatched ] = useState(false);

  const unmatched = useQuery({
    queryKey: OBM_UNMATCHED_KEY,
    queryFn: () => gql(ObmUnmatchedQuery),
    enabled: showUnmatched,
    staleTime: Infinity
  });

  function refresh() {
    onImported();
    void queryClient.invalidateQueries({ queryKey: OBM_UNMATCHED_KEY });
  }

  function start(): boolean {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); onBusy(true);
    return true;
  }
  function finish() {
    busyRef.current = false; setBusy(false); onBusy(false);
  }

  async function send() {
    if (busyRef.current || blocked) return;
    setFailure(null); setCodeError(null); setRejectedLines([]); setDone(null);
    const file = fileInput.current?.files?.[0] ?? null;
    if (!file) { setFailure(OBM_NO_FILE); return; }
    const stepUpCode = code.trim();
    if (!STEP_UP_CODE.test(stepUpCode)) { setCodeError(CODE_MISSING_TEXT); return; }
    // Daqui em diante o código não se reusa: esvazia em TODO envio, inclusive
    // com o arquivo recusado aqui (pré-voo F-05).
    setCode("");
    if (fileTooLarge(file, OBM_MAX_BYTES)) { setFailure(OBM_FILE_TOO_LARGE); return; }
    if (!start()) return;
    try {
      const fileBase64 = await readFileBase64(file);
      const { data, fieldErrors } = await gql(ImportObmCatalogMutation, { fileBase64, code: stepUpCode });
      const payload = data?.importObmCatalog ?? null;
      if (!payload) {
        const refusal = fieldErrors[0];
        setFailure(refusal ? `${refusal.code} — ${refusal.message}` : obmImportErrorText([]));
        return;
      }
      if (payload.ok) {
        setDone(obmImportText(payload));
        if (fileInput.current) fileInput.current.value = "";
        refresh();
        return;
      }
      const codeErrors = payload.errors.filter((e) => e.path === "code");
      const others = payload.errors.filter((e) => e.path !== "code");
      if (codeErrors.length > 0) setCodeError(codeErrors.map((e) => e.message).join(" "));
      if (others.length > 0 || codeErrors.length === 0) setFailure(obmImportErrorText(others));
      setRejectedLines(payload.rejectedLines ?? []);
    } catch (err) {
      setFailure(obmRequestErrorText(err));
      // Rede/timeout: o api pode ter concluído; relê mesmo assim.
      if (!(err instanceof GraphQLRefusal)) refresh();
    } finally {
      finish();
    }
  }

  const rows: ObmPresentationView[] = unmatched.data?.data?.medicationCatalog.obmUnmatched ?? [];
  const unmatchedError = unmatched.data?.fieldErrors[0];

  return (
    <section aria-label={OBM_TITLE}>
      <Panel title={OBM_TITLE}>
        <p style={muted}>{OBM_INTRO}</p>
        <label style={fileLabel}>
          <span>{OBM_FILE_LABEL}</span>
          <input ref={fileInput} type="file" accept=".csv,text/csv" aria-label="Arquivo oficial do OBM" /* proposta */ />
        </label>
        <Field label="Código" name="obm-code" autoComplete="one-time-code" value={code} onChange={setCode}
          helpText={STEP_UP_CODE_HELP_TEXT} />
        {codeError && (codeError === CODE_MISSING_TEXT ? <ErrorState message={codeError} /> : <StepUpCodeError message={codeError} />)}
        <div>
          <Button onClick={() => void send()} busy={busy} disabled={busy || blocked}>Importar OBM</Button>
        </div>
        {failure && <ErrorState message={failure} />}
        {rejectedLines.length > 0 && (
          <ul aria-label="linhas recusadas" /* proposta */ style={list}>
            {rejectedLines.map((r) => <li key={`${r.line}-${r.column ?? ""}-${r.code}`}>{rejectedLineText(r)}</li>)}
          </ul>
        )}
        {done && <p role="status" style={{ margin: 0, fontSize: 12.5, color: "var(--ok)" }}>{done}</p>}

        {!showUnmatched ? (
          <div>
            <Button variant="secondary" onClick={() => setShowUnmatched(true)}>{OBM_SHOW_UNMATCHED}</Button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ fontSize: 12.5 }}>{OBM_UNMATCHED_TITLE}</strong>
            {unmatched.isPending && <p>carregando…</p>}
            {unmatched.isError && <ErrorState message={obmRequestErrorText(unmatched.error)} />}
            {unmatchedError && <ErrorState message={`${unmatchedError.code} — ${unmatchedError.message}`} />}
            {unmatched.isSuccess && !unmatchedError && (rows.length === 0
              ? <EmptyState message={OBM_UNMATCHED_EMPTY} />
              : (
                <>
                  {rows.length >= OBM_PAGE && <p style={muted}>{obmUnmatchedTruncated(OBM_PAGE)}</p>}
                  <DataTable<ObmPresentationView>
                    columns={[
                      { key: "amppCode", label: "AMPP", render: (p) => p.amppCode },
                      { key: "vmpCode", label: "VMP", render: (p) => p.vmpCode },
                      { key: "catmatCode", label: "CATMAT", render: (p) => (p.catmatCode == null ? "—" : String(p.catmatCode)) },
                      { key: "description", label: "Descrição", render: (p) => p.description }
                    ]}
                    rows={rows}
                    rowKey={(p) => p.amppCode}
                  />
                </>
              ))}
          </div>
        )}
      </Panel>
    </section>
  );
}

const fileLabel: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink2)" };
const list: CSSProperties = { margin: 0, paddingLeft: 18, fontSize: 12.5 };
const muted: CSSProperties = { margin: 0, fontSize: 11.5, color: "var(--ink3)" };
const row: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap" };
