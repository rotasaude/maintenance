import { describe, expect, it } from "vitest";
import { BNAFAR_MOCK_KEY, BNAFAR_MOCK_NOTICE, alertLines, bnafarErrorText, bnafarMockOn, domainLabel, environmentLabel } from "./bnafar";

describe("bnafarMockOn", () => {
  it("só pelo estado ligado de bnafar_mock; ausente (produção) é desligado", () => {
    expect(bnafarMockOn([ { key: BNAFAR_MOCK_KEY, enabled: true } ])).toBe(true);
    expect(bnafarMockOn([ { key: BNAFAR_MOCK_KEY, enabled: false } ])).toBe(false);
    expect(bnafarMockOn([ { key: "bnafar", enabled: true } ])).toBe(false);
    expect(bnafarMockOn([])).toBe(false);
  });

  it("o aviso diz simulada e que nada chega ao Ministério", () => {
    expect(BNAFAR_MOCK_NOTICE).toBe(
      "Esta cidade envia à BNAFAR SIMULADA — as remessas recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde (fora de produção)."
    );
  });
});

describe("rótulos do envio", () => {
  it("environmentLabel", () => {
    expect(environmentLabel("homologation")).toBe("homologação");
    expect(environmentLabel("production")).toBe("produção");
    expect(environmentLabel("xpto")).toBe("xpto");
  });

  it("domainLabel; código desconhecido aparece cru", () => {
    expect(domainLabel("vector_control")).toBe("endemias e zoonoses");
    expect(domainLabel("medication")).toBe("medicamentos");
    expect(domainLabel("immunobiological")).toBe("vacinas");
    expect(domainLabel("insumos")).toBe("insumos");
  });

  it("alertLines usa as frases do dashboard", () => {
    expect(alertLines({ late: 1, rejected: 2, lost: 0, lastFinishedOn: null })).toEqual([
      "1 remessa ainda não concluída pela BNAFAR depois das 15:00 do dia seguinte.",
      "2 registros recusados ainda podem ser corrigidos e reenviados hoje.",
    ]);
    expect(alertLines({ late: 3, rejected: 1, lost: 1, lastFinishedOn: null })).toEqual([
      "3 remessas ainda não concluídas pela BNAFAR depois das 15:00 do dia seguinte.",
      "1 registro recusado ainda pode ser corrigido e reenviado hoje.",
      "1 registro perdido nos últimos 30 dias — o administrador da cidade vê o motivo no dashboard.",
    ]);
    expect(alertLines({ late: 0, rejected: 0, lost: 4, lastFinishedOn: null })).toEqual([
      "4 registros perdidos nos últimos 30 dias — o administrador da cidade vê o motivo no dashboard.",
    ]);
    expect(alertLines({ late: 0, rejected: 0, lost: 0, lastFinishedOn: null })).toEqual([]);
  });

  it("bnafarErrorText; desconhecido cru, vazio vazio", () => {
    expect(bnafarErrorText([ { message: "environment_not_allowed" } ])).toBe("o ambiente de homologação só existe fora de produção");
    expect(bnafarErrorText([ { message: "ambiente inválido" } ])).toBe("ambiente inválido");
    expect(bnafarErrorText([ { message: "environment_not_allowed" }, { message: "outra" } ])).toBe("o ambiente de homologação só existe fora de produção; outra");
    expect(bnafarErrorText([])).toBe("");
  });
});
