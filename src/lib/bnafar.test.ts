import { describe, expect, it } from "vitest";
import { BNAFAR_MOCK_KEY, BNAFAR_MOCK_NOTICE, bnafarMockOn } from "./bnafar";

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
