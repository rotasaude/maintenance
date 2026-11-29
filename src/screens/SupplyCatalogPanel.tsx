// src/screens/SupplyCatalogPanel.tsx
// Catálogo de materiais da plataforma (módulo 27; contrato §2, §8, Q6, Q16,
// Q33). Vale para TODAS as cidades do ambiente: o api traz o CATMAT, classes
// 6515 e 6550, da API aberta do Compras.gov, compara com a versão atual
// (entrou/mudou/saiu) e dá a cada material um grupo pela regra do PDM. A
// revisão é só leitura (Q6): a correção é no YAML de regras do api, que vale
// depois do deploy ou do reinício do api (pré-voo A9).
//
// Consulta PRÓPRIA, como o catálogo de medicamentos: contra um api sem o 27 a
// validação recusa o documento inteiro, e só este painel cai. Uma importação
// por vez entre as quatro da tela (pré-voo P4): `disabled` chega de fora, e a
// importação daqui sobe por `onRunningChange`; o aviso de importação em curso
// fica no painel do CATMAT de medicamentos. Frases que o contrato não fixa são
// PROPOSTAS (pré-voo §5, aprovadas na Q33).
import { useEffect, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gql } from "../lib/api";
import { graphql } from "../gql";
import { GraphQLRefusal } from "../lib/errors";
import { REVIEW_PAGE } from "../lib/medications";
import {
  groupCountsText, groupLabel, supplyImportText, supplyReleaseText, type SupplyReviewItemView
} from "../lib/supplies";
import { Panel } from "../components/Panel";
import { Button } from "../components/Button";
import { ConfirmButton } from "../components/ConfirmButton";
import { Tag } from "../components/Tag";
import { DataTable } from "../components/DataTable";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";

const SupplyCatalogQuery = graphql(`
  query SupplyCatalog($first: Int!) {
    supplyCatalog {
      currentRelease { id importedAt itemsCount hiddenCount }
      groupCounts { group count }
      reviewItems(first: $first) { catmatCode classCode pdmName description supplyUnit unitReview group sigtapCode }
    }
  }
`);

const ImportSupplyCatalogMutation = graphql(`
  mutation ImportSupplyCatalog {
    importSupplyCatalog { ok releaseId added changed removed errors { path message } }
  }
`);

const TITLE = "Catálogo de materiais — CATMAT, classes 6515 e 6550 (todas as cidades do ambiente)";
const QUERY_KEY = [ "platform", "supplyCatalog" ];
const OLD_API_CODES = new Set([ "undefinedField" ]);
const REVIEW_TITLE = "Materiais para revisar";
const REVIEW_EMPTY = "nenhum material para revisar";
const reviewTruncated = (n: number) => `mostrando os ${n} primeiros`;

function requestErrorText(err: unknown): string {
  if (err instanceof GraphQLRefusal && OLD_API_CODES.has(err.code)) {
    return "esta API ainda não tem o catálogo de materiais — o api do módulo 27 precisa subir antes do maintenance";
  }
  return err instanceof Error ? err.message : "erro inesperado";
}

type Outcome = { tone: "done" | "failed"; text: string };
type Props = { disabled: boolean; onRunningChange(running: boolean): void };

export function SupplyCatalogPanel({ disabled, onRunningChange }: Props) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => gql(SupplyCatalogQuery, { first: REVIEW_PAGE }),
    staleTime: Infinity
  });
  const [ outcome, setOutcome ] = useState<Outcome | null>(null);

  function settle(text: string, ok: boolean) {
    setOutcome({ tone: ok ? "done" : "failed", text });
    if (ok) void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }

  const supplyImport = useMutation({
    mutationFn: () => gql(ImportSupplyCatalogMutation),
    onMutate: () => setOutcome(null),
    onSuccess: ({ data, fieldErrors }) => {
      const payload = data?.importSupplyCatalog ?? null;
      if (!payload) {
        // Recusa do envelope (FORBIDDEN, …): o payload vem nulo e o motivo em `errors`.
        const refusal = fieldErrors[0];
        settle(refusal ? `${refusal.code} — ${refusal.message}` : supplyImportText({ ok: false, errors: [] }), false);
        return;
      }
      settle(supplyImportText(payload), payload.ok);
    },
    // Rede/timeout: o api pode ter concluído; relê a versão atual mesmo assim.
    onError: (err) => {
      settle(requestErrorText(err), false);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    }
  });

  const running = supplyImport.isPending;
  useEffect(() => {
    onRunningChange(running);
    // Desmontar durante a importação não pode deixar o pai travado.
    return running ? () => onRunningChange(false) : undefined;
  }, [ running, onRunningChange ]);

  const catalog = query.data?.data?.supplyCatalog ?? null;
  const fieldError = query.data?.fieldErrors[0];
  const loaded = query.isSuccess && !fieldError;
  const review: SupplyReviewItemView[] = catalog?.reviewItems ?? [];

  return (
    <section aria-label={TITLE}>
      <Panel title={TITLE} actions={<Button onClick={() => { setOutcome(null); void query.refetch(); }} busy={query.isFetching}>atualizar</Button>}>
        <p style={muted}>
          A importação traz os materiais de uso em saúde do CATMAT (Compras.gov) e diz o que entrou, mudou e saiu. Cada material
          recebe um grupo pela regra do PDM. Os que ficam em “outro material” ou com a unidade a conferir aparecem abaixo; a
          correção é na regra do api; depois do deploy (ou do reinício do api), a próxima carga aplica. Em produção, a carga é
          feita pela rake do operador.
        </p>
        {query.isPending && <p>carregando…</p>}
        {query.isError && <ErrorState message={requestErrorText(query.error)} />}
        {fieldError && <ErrorState message={`${fieldError.code} — ${fieldError.message}`} />}
        {loaded && <p style={line}>{supplyReleaseText(catalog?.currentRelease)}</p>}
        {catalog && <p style={line}>{groupCountsText(catalog.groupCounts)}</p>}
        {catalog && (
          <div>
            <ConfirmButton
              label="Importar catálogo de materiais"
              confirmLabel="confirmar: importar o catálogo de materiais agora"
              busy={running}
              disabled={disabled || running}
              onConfirm={() => supplyImport.mutate()}
            />
          </div>
        )}
        {outcome?.tone === "done" && <p role="status" style={{ ...line, color: "var(--ok)" }}>{outcome.text}</p>}
        {outcome?.tone === "failed" && <ErrorState message={outcome.text} />}

        {catalog && (
          <section aria-label={REVIEW_TITLE} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ fontSize: 12.5 }}>{REVIEW_TITLE}</strong>
            {review.length === 0 ? <EmptyState message={REVIEW_EMPTY} /> : (
              <>
                {review.length >= REVIEW_PAGE && <p style={muted}>{reviewTruncated(REVIEW_PAGE)}</p>}
                <DataTable<SupplyReviewItemView>
                  columns={[
                    { key: "catmatCode", label: "CATMAT", render: (i) => String(i.catmatCode) },
                    { key: "classCode", label: "Classe", render: (i) => String(i.classCode) },
                    { key: "pdmName", label: "PDM", render: (i) => i.pdmName },
                    { key: "description", label: "Descrição", render: (i) => i.description },
                    {
                      key: "supplyUnit", label: "Unidade de fornecimento",
                      render: (i) => (i.unitReview ? <>{i.supplyUnit} <Tag tone="warn">unidade a conferir</Tag></> : i.supplyUnit)
                    },
                    { key: "group", label: "Grupo", render: (i) => groupLabel(i.group) },
                    { key: "sigtapCode", label: "SIGTAP", render: (i) => i.sigtapCode ?? "—" }
                  ]}
                  rows={review}
                  rowKey={(i) => i.catmatCode}
                />
              </>
            )}
          </section>
        )}
      </Panel>
    </section>
  );
}

const muted: CSSProperties = { margin: 0, fontSize: 11.5, color: "var(--ink3)" };
const line: CSSProperties = { margin: 0, fontSize: 12.5 };
