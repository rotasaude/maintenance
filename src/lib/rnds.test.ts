import { describe, expect, it } from "vitest";
import {
  RNDS_MOCK_KEY, RNDS_MOCK_NOTICE, RNDS_MOCK_NOTICE_BOTH, RNDS_MOCK_NOTICE_IDLE, RNDS_MOCK_NOTICE_REGULATION,
  rndsMockNotice, rndsMockOn
} from "./rnds";

describe("rndsMockOn", () => {
  it("só pelo estado ligado de rnds_mock; ausente (produção) é desligado", () => {
    expect(rndsMockOn([ { key: RNDS_MOCK_KEY, enabled: true } ])).toBe(true);
    expect(rndsMockOn([ { key: RNDS_MOCK_KEY, enabled: false } ])).toBe(false);
    expect(rndsMockOn([ { key: "rnds_immunization", enabled: true } ])).toBe(false);
    expect(rndsMockOn([])).toBe(false);
  });

  it("o aviso diz simulada e que nada chega ao Ministério", () => {
    expect(RNDS_MOCK_NOTICE).toBe(
      "Esta cidade envia as vacinas à RNDS SIMULADA — as doses recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde nem ao Meu SUS Digital (fora de produção)."
    );
  });
});

describe("rndsMockNotice", () => {
  const f = (key: string, enabled: boolean) => ({ key, enabled });
  it.each([
    [ "só vacinas", true, false, RNDS_MOCK_NOTICE ],
    [ "só regulação", false, true, RNDS_MOCK_NOTICE_REGULATION ],
    [ "os dois", true, true, RNDS_MOCK_NOTICE_BOTH ],
    [ "nenhum", false, false, RNDS_MOCK_NOTICE_IDLE ]
  ])("simulado ligado, %s", (_n, vac, reg, expected) => {
    expect(rndsMockNotice([ f("rnds_mock", true), f("rnds_immunization", vac), f("rnds_regulation", reg) ])).toBe(expected);
  });

  it("sem rnds_mock ligado ou ausente (produção): nulo", () => {
    expect(rndsMockNotice([ f("rnds_mock", false), f("rnds_immunization", true) ])).toBeNull();
    expect(rndsMockNotice([ f("rnds_immunization", true), f("rnds_regulation", true) ])).toBeNull();
  });

  it("os textos novos", () => {
    expect(RNDS_MOCK_NOTICE_REGULATION).toBe(
      "Esta cidade envia a regulação à RNDS SIMULADA — os pedidos recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde (fora de produção)."
    );
    expect(RNDS_MOCK_NOTICE_REGULATION).not.toMatch(/vacina|Meu SUS/);
    expect(RNDS_MOCK_NOTICE_BOTH).toBe(
      "Esta cidade envia as vacinas e a regulação à RNDS SIMULADA — as doses e os pedidos recebem aceite ou recusa de exemplo e não chegam ao Ministério da Saúde nem ao Meu SUS Digital (fora de produção)."
    );
    expect(RNDS_MOCK_NOTICE_IDLE).toBe(
      "A RNDS SIMULADA está ligada, mas nenhum envio à RNDS está ligado — nada é enviado (fora de produção)."
    );
  });
});
