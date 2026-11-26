// Aba "BNAFAR" do detalhe da cidade (módulo 27b; contrato Q9, Q39, Q41):
// situação do envio, tipos ligados e a troca de ambiente. Consulta PRÓPRIA
// (como o PecConfigPanel): contra um api sem o 27b a validação recusa o
// documento, e só esta aba cai. Nenhuma credencial, remessa ou dado de
// paciente passa por aqui.
//
// Trocar para `homologation` não leva segredo: useMutation. Voltar a
// `production` exige o TOTP (Q39): chama `gql` direto, sem useMutation, para o
// código nunca ir ao cache de mutations; é limpo assim que o pedido sai.
// Frases que o contrato não fixa são PROPOSTAS.
import { useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gql } from "../lib/api";
import { graphql } from "../gql";
import { GraphQLRefusal } from "../lib/errors";
import { alertLines, bnafarErrorText, domainLabel, environmentLabel } from "../lib/bnafar";
import { fmtMapDate } from "../lib/fieldMaps";
import { Panel } from "../components/Panel";
import { Field } from "../components/Field";
import { Button } from "../components/Button";
import { ConfirmButton } from "../components/ConfirmButton";
import { ErrorState } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { STEP_UP_CODE, STEP_UP_CODE_HELP_TEXT, StepUpCodeError } from "../components/StepUpCode";
import { CODE_MISSING_TEXT } from "./NotifiableDiseaseListForm";

const CityBnafarStatusQuery = graphql(`
  query CityBnafarStatus($slug: String!) {
    cityBnafarStatus(citySlug: $slug) {
      environment environmentEditable startedOn enabledDomains
      alert { late rejected lost lastFinishedOn }
    }
  }
`);

const SetBnafarEnvironmentMutation = graphql(`
  mutation SetBnafarEnvironment($citySlug: String!, $environment: String!, $code: String) {
    setBnafarEnvironment(citySlug: $citySlug, environment: $environment, code: $code) { ok errors { path message } }
  }
`);

const TITLE = "Envio à BNAFAR"; // proposta
const BANNER_LABEL = "situação do envio à BNAFAR"; // proposta
const NOT_EDITABLE = "o ambiente só se troca fora de produção"; // proposta
const NOT_FOUND = "cidade inexistente"; // proposta
const SWITCH_NOTE = "A troca muda a credencial em uso; o envio do dia seguinte já vai para o ambiente novo."; // proposta
const OLD_API = "o api ainda não tem o envio à BNAFAR: suba o api do módulo 27b antes do maintenance";

function requestErrorText(err: unknown): string {
  if (err instanceof GraphQLRefusal && err.code === "undefinedField") return OLD_API;
  return err instanceof Error ? err.message : "erro inesperado"; // proposta
}

type UserError = { path?: string | null; message: string };
type Payload = { ok: boolean; errors: UserError[] } | null | undefined;

export function BnafarStatusPanel({ slug }: { slug: string }) {
  const queryClient = useQueryClient();
  const queryKey = [ "city", slug, "bnafar" ];
  const query = useQuery({ queryKey, queryFn: () => gql(CityBnafarStatusQuery, { slug }), staleTime: Infinity });
  const status = query.data?.data?.cityBnafarStatus ?? null;
  const fieldError = query.data?.fieldErrors[0];

  const [ code, setCode ] = useState("");
  const [ busy, setBusy ] = useState(false);
  const busyRef = useRef(false);
  const [ codeError, setCodeError ] = useState<string | null>(null);
  const [ failure, setFailure ] = useState<string | null>(null);

  // A troca muda o `credential:bnafar` da aba Funcionalidades: relê as duas.
  function refreshAll() {
    void queryClient.invalidateQueries({ queryKey: [ "city", slug, "features" ] });
    return queryClient.invalidateQueries({ queryKey });
  }

  // Resultado de uma troca. Payload nulo = resultado desconhecido (pode ter
  // comitado): mostra o código do erro de campo e relê as duas abas. O mesmo vale
  // para a exceção de rede/HTTP (onError e o catch de goProduction).
  function settle(payload: Payload, fieldErrors: GraphQLRefusal[]) {
    if (payload == null) {
      const refusal = fieldErrors[0];
      setFailure(refusal ? `${refusal.code} — ${refusal.message}` : "erro inesperado"); // proposta
      void refreshAll();
      return;
    }
    if (payload.ok) { void refreshAll(); return; }
    const codeErrors = payload.errors.filter((e) => e.path === "code");
    const others = payload.errors.filter((e) => e.path !== "code");
    if (codeErrors.length > 0) setCodeError(codeErrors.map((e) => e.message).join(" "));
    if (others.length > 0 || codeErrors.length === 0) setFailure(bnafarErrorText(others));
  }

  // Ida a homologação: sem segredo, então useMutation.
  const toHomologation = useMutation({
    mutationFn: () => gql(SetBnafarEnvironmentMutation, { citySlug: slug, environment: "homologation" }),
    onSuccess: ({ data, fieldErrors }) => settle(data?.setBnafarEnvironment, fieldErrors),
    onError: (err) => { setFailure(requestErrorText(err)); void refreshAll(); }
  });

  function goHomologation() {
    setFailure(null); setCodeError(null);
    toHomologation.mutate();
  }

  // Volta a produção: `gql` direto; o código não passa por useMutation.
  async function goProduction() {
    if (busyRef.current) return;
    setFailure(null); setCodeError(null);
    const stepUpCode = code.trim();
    if (!STEP_UP_CODE.test(stepUpCode)) { setCodeError(CODE_MISSING_TEXT); return; }
    busyRef.current = true; setBusy(true);
    const request = gql(SetBnafarEnvironmentMutation, { citySlug: slug, environment: "production", code: stepUpCode });
    // O código é consumido a cada tentativa (step-up): esvazia assim que o pedido sai.
    setCode("");
    try {
      const { data, fieldErrors } = await request;
      settle(data?.setBnafarEnvironment, fieldErrors);
    } catch (err) {
      setFailure(requestErrorText(err));
      void refreshAll();
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }

  const lines = status ? alertLines(status.alert) : [];
  const pending = toHomologation.isPending || busy;
  const inProduction = status?.environment === "production";
  const notFound = query.isSuccess && !status && !fieldError;

  return (
    <section aria-label={TITLE}>
      <Panel title={TITLE} actions={<Button onClick={() => void query.refetch()} busy={query.isFetching}>atualizar</Button>}>
        {query.isPending && <p>carregando…</p>}
        {query.isError && <ErrorState message={requestErrorText(query.error)} />}
        {fieldError && <ErrorState message={`${fieldError.code} — ${fieldError.message}`} />}
        {notFound && <EmptyState message={NOT_FOUND} />}
        {status && (
          <>
            {lines.length > 0 && (
              <div role="alert" aria-label={BANNER_LABEL} style={banner}>
                {lines.map((line) => <p key={line} style={{ margin: 0 }}>{line}</p>)}
              </div>
            )}
            <div style={column}>
              <span>{/* proposta */}Ambiente: {environmentLabel(status.environment)}</span>
              <span>{/* proposta */}Envio desde: {status.startedOn ? fmtMapDate(status.startedOn) : "ainda não começou"}</span>
              <span>{/* proposta */}Última remessa concluída: {status.alert.lastFinishedOn ? fmtMapDate(status.alert.lastFinishedOn) : "nenhuma ainda"}</span>
              <span>{/* proposta */}Tipos ligados ao envio: {status.enabledDomains.length > 0 ? status.enabledDomains.map(domainLabel).join(", ") : "nenhum"}</span>
            </div>

            {failure && <ErrorState message={failure} />}

            {!status.environmentEditable && <p style={note}>{NOT_EDITABLE}</p>}
            {status.environmentEditable && (
              <div style={column}>
                <p style={note}>{SWITCH_NOTE}</p>
                {inProduction ? (
                  <div>
                    {/* proposta: rótulos dos botões */}
                    <ConfirmButton label="trocar para homologação"
                      confirmLabel="confirmar: trocar o envio desta cidade para homologação"
                      busy={toHomologation.isPending} disabled={pending} onConfirm={goHomologation} />
                  </div>
                ) : (
                  <>
                    <Field label="Código" name="code" autoComplete="one-time-code" value={code}
                      onChange={setCode} helpText={STEP_UP_CODE_HELP_TEXT} />
                    {codeError && (codeError === CODE_MISSING_TEXT ? <ErrorState message={codeError} /> : <StepUpCodeError message={codeError} />)}
                    <div>
                      {/* proposta: rótulos dos botões */}
                      <ConfirmButton label="trocar para produção"
                        confirmLabel="confirmar: trocar o envio desta cidade para produção"
                        busy={busy} disabled={pending} onConfirm={() => void goProduction()} />
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </Panel>
    </section>
  );
}

const note: CSSProperties = { margin: 0, fontSize: 11.5, color: "var(--ink3)" };
const column: CSSProperties = { display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 };
const banner: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, padding: 8, border: "1px solid var(--warn)", borderRadius: 6, fontSize: 12.5, color: "var(--warn)" };
